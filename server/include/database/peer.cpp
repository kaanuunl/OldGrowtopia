#include "pch.hpp"
#include "tools/random.hpp"
#include "action/dialog_return/premium.hpp"
#include "action/dialog_return/grow_pass.hpp"
#include "tools/site_bridge.hpp"
#include "action/dialog_return/life_goals.hpp"
#include "action/dialog_return/achievements.hpp"
#include "tools/anticheat.hpp"
#include "database/punch_effects.hpp" // @note RENDERER_PUNCH
#include "tools/site_role.hpp"
#include "items.hpp"
#include "world.hpp"
#include "onVariant/SetClothing.hpp"
#include "onVariant/CountryState.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "commands/punch.hpp"
#include "tools/string.hpp"
#include "playmods.hpp"

#include "peer.hpp"

/**
 * Splits into lines.
 *
 * World lists are stored in the database as text, one per line;
 * the site side reads the same format too.
 */
static std::vector<std::string> split_lines(const std::string &text)
{
    std::vector<std::string> out{};
    std::size_t start = 0ull;
    while (start < text.size())
    {
        std::size_t end = text.find('\n', start);
        if (end == std::string::npos) end = text.size();
        if (end > start) out.emplace_back(text.substr(start, end - start));
        start = end + 1ull;
    }
    return out;
}

bool peer::exists(const std::string &growid)
{
    ::hStmt hStmt{ "SELECT 1 FROM peer WHERE growid = ? LIMIT 1" };

    MYSQL_BIND param = make_bind_in(growid); // WHERE
    hStmt.bind_param(&param);
    hStmt.execute();

    return (!mysql_stmt_store_result(hStmt.pStmt) && mysql_stmt_num_rows(hStmt.pStmt) > 0);
}

::blob slot::to_blob() const
{
    ::blob blob;
    blob.i16(this->id);
    blob.i16(this->count);

    return blob;
}

template<typename T>
void peer::mysql_insert(const std::string &column, const T &value)
{
    ::hStmt hStmt{ std::format("INSERT INTO peer ({}) VALUES (?)", column).c_str() };

    MYSQL_BIND param = make_bind_in(value); // VALUES
    hStmt.bind_param(&param);
    hStmt.execute();
}
template void peer::mysql_insert<signed>(const std::string&, const signed&);
template void peer::mysql_insert<unsigned>(const std::string&, const unsigned&);
template void peer::mysql_insert<float>(const std::string&, const float&);
template void peer::mysql_insert<std::string>(const std::string&, const std::string&);

template<typename T>
void peer::mysql_update(const std::string &column, const T &value)
{
    if (this->collect) { this->collect->set(column, value); return; }
    ::hStmt hStmt{ std::format("UPDATE peer SET {} = ? WHERE growid = ?", column).c_str() };

    MYSQL_BIND params[2] = {
        make_bind_in(value),       // SET
        make_bind_in(this->growid) // WHERE
    };
    hStmt.bind_param(params);
    hStmt.execute();
}
template void peer::mysql_update<signed>(const std::string&, const signed&);
template void peer::mysql_update<unsigned>(const std::string&, const unsigned&);
template void peer::mysql_update<float>(const std::string&, const float&);
template void peer::mysql_update<std::string>(const std::string&, const std::string&);

template<typename T>
T peer::mysql_select(const std::string &column, const std::string &arg)
{
    T value{};
    ::hStmt hStmt{ std::format("SELECT {}({}) FROM peer WHERE growid = ? LIMIT 1", arg, column).c_str() };

    MYSQL_BIND param = make_bind_in(this->growid); // WHERE
    hStmt.bind_param(&param);

    u_long length = 0;
    MYSQL_BIND result = make_bind_out(value);
    result.length = &length;
    mysql_stmt_bind_result(hStmt.pStmt, &result);

    hStmt.execute();
    fetch_whole(hStmt.pStmt, result, length, value); // @note reads in full a row that does not fit the buffer
    /*
      Trim to the REAL length.

      `make_bind_out` allocates a large buffer (8 KiB for text, a world's size for a
      blob). Text was being narrowed but the BLOB was not: the inventory decoder
      could not know where the bytes read ended and treated the rest of the buffer
      as data too.
    */
    if constexpr (std::is_same_v<T, std::string> || std::is_same_v<T, std::vector<u_char>>)
        value.resize(length);

    return value;
}
template signed      peer::mysql_select<signed>(const std::string&, const std::string&);
template long long   peer::mysql_select<long long>(const std::string&, const std::string&);
template std::string peer::mysql_select<std::string>(const std::string&, const std::string&);
/* since we will only select during mysql_select_all */ // @note add templates here if use select outside of this file.

void peer::mysql_select_all()
{
    this->user_id    = this->mysql_select<signed>("uid");
    this->growid     = this->mysql_select<std::string>("growid");
    this->password   = this->mysql_select<std::string>("password");
    this->created_at = this->mysql_select<std::time_t>("created_at", "UNIX_TIMESTAMP");

    /*
      The game state is read back.

      The original version read only the inventory; gems, level and XP were
      reset on every login. Since the site will display these columns, both must
      see the same value.
    */
    this->gems = this->mysql_select<signed>("gems");
    if (const signed lvl = this->mysql_select<signed>("level"); lvl > 0)
        this->level[0ull] = static_cast<u_short>(lvl);
    this->level[1ull] = static_cast<u_short>(this->mysql_select<signed>("xp"));
    this->role = static_cast<u_char>(this->mysql_select<signed>("role"));
    this->titles = this->mysql_select<signed>("titles");
    this->role_skin = this->mysql_select<signed>("role_skin");
    this->silent = false; // @note /invis and /ghost are session-only; ignore old saved visibility
    this->state &= ~(S_GHOST | S_INVISIBLE);
    this->quest_day = this->mysql_select<signed>("quest_day");
    this->home_world = this->mysql_select<std::string>("home_world").substr(0, 24);
    for (const std::string &w : split_lines(this->mysql_select<std::string>("fav_worlds")))
        if (!w.empty() && w.size() <= 24 && this->fav_worlds.size() < FAV_WORLDS_MAX) this->fav_worlds.emplace_back(w);
    this->life.decode(this->mysql_select<std::string>("life_goals"));

    this->banned_until = this->mysql_select<long long>("banned_until");
    this->muted_until  = this->mysql_select<long long>("muted_until");
    this->ban_reason   = this->mysql_select<std::string>("ban_reason");
    this->sub_until    = this->mysql_select<long long>("sub_until");
    this->royal_until  = this->mysql_select<long long>("royal_until");
    this->starter_pack_at = this->mysql_select<long long>("starter_pack_at");
    this->store_once = this->mysql_select<std::string>("store_once").substr(0, 1024);
    this->supporter_paid = (u_char)std::clamp(this->mysql_select<signed>("supporter"), 0, 2); // @note written by the website only
    this->premium_day  = this->mysql_select<signed>("premium_day");
    this->pass_points  = this->mysql_select<signed>("pass_points");
    this->pass_season  = this->mysql_select<signed>("pass_season");
    this->pass_free    = (unsigned long long)this->mysql_select<long long>("pass_free");
    this->pass_royal   = (unsigned long long)this->mysql_select<long long>("pass_royal");
    this->pass_content = this->mysql_select<signed>("pass_content");
    this->royal_gems_day = this->mysql_select<signed>("royal_gems_day");
    this->profile.decode(this->mysql_select<std::vector<u_char>>("profile"));
    this->wl_bank      = std::max(0ll, this->mysql_select<long long>("wl_bank"));
    this->lock_synced  = this->mysql_select<long long>("lock_synced");
    this->session_started = std::time(nullptr);

    /*
      The world lists are read back.

      As long as they were not read, `persist` wrote an empty array and the worlds
      the player had locked were erased from the record on every login - "My
      Worlds" in the wrench dialog always came out empty.

      The LAST element of `recent_worlds` is the world the PLAYER IS IN; since at
      login they are not anywhere it is deliberately left empty, the history is
      lined up in front of it.
    */
    {
        /*
          "My worlds" COMES FROM THE WORLD TABLE.

          In the original version there was no code that filled this array - the list
          in the wrench menu was always empty. Ownership already lives in the
          `world.owner` column; that is the one correct source.
        */
        this->my_worlds.fill("");
        {
            std::size_t i = 0ull;
            const std::string query = std::format(
                "SELECT name FROM world WHERE owner = {} ORDER BY name", this->user_id
            );
            if (this->user_id != 0 && !mysql_query(db, query.c_str()))
            {
                if (MYSQL_RES *result = mysql_store_result(db))
                {
                    while (MYSQL_ROW row = mysql_fetch_row(result))
                    {
                        if (i >= this->my_worlds.size()) break;
                        if (row[0]) this->my_worlds[i++] = row[0];
                    }
                    mysql_free_result(result);
                }
            }
        }

        const std::vector<std::string> recent = split_lines(this->mysql_select<std::string>("recent_worlds"));
        this->recent_worlds.fill("");
        const std::size_t history = this->recent_worlds.size() - 1ull;
        const std::size_t take = std::min(recent.size(), history);
        for (std::size_t i = 0ull; i < take; ++i)
            this->recent_worlds[i] = recent[recent.size() - take + i];
    }

    /*
      INVENTORY - if it cannot be read, it is NOT TOUCHED.

      This blob is all of the player's items. If a read came back short/corrupt,
      garbage values used to be decoded and then `persist` wrote them back to the
      record: a read error turned into permanent item loss. Now `slots` is not
      modified without the format being verified.
    */
    /*
      CLOTHING, SKIN AND HAIR COLOUR.

      The `clothing` column existed but nothing was written to it or read from it:
      the player started naked on every login, and what they last wore was not
      remembered. Format:
        u32 'CLO1' | 10 x i16 item | u32 skin colour | u32 hair colour | u16 n | n x i16 favourite
      A worn item that is not in the backpack (sold, gone to escrow) is not worn;
      this check is done after the inventory is read.
    */
    /* Rift Cape / Rift Wings looks (rift.cpp); without a record they keep the defaults */
    {
        const std::vector<u_char> rift = this->mysql_select<std::vector<u_char>>("rift");
        u_int magic{};
        if (rift.size() >= 4 * 13 && (memcpy(&magic, rift.data(), 4), magic == RIFT_MAGIC))
        {
            std::size_t at = 4;
            for (::rift_look *look : { &this->rift_cape, &this->rift_wings })
            {
                memcpy(&look->flags, rift.data() + at, 4); at += 4;
                for (u_int &c : look->colors) { memcpy(&c, rift.data() + at, 4); at += 4; }
                memcpy(&look->cycle, rift.data() + at, 4); at += 4;
            }
            this->rift_set = true;
        }
    }

    /* Timed mods (consumables.cpp): u32 'MOD1' | u16 n | n x (u8 kind, i16 item, u32 until) */
    {
        const std::vector<u_char> mods = this->mysql_select<std::vector<u_char>>("mods");
        u_int magic{};
        u_short n{};
        if (mods.size() >= 6 && (memcpy(&magic, mods.data(), 4), magic == MODS_MAGIC) && (memcpy(&n, mods.data() + 4, 2), mods.size() >= 6u + n * 7u))
        {
            const long long now = (long long)std::time(nullptr);
            for (std::size_t k = 0, at = 6; k < std::min<u_short>(n, 64); ++k, at += 7)
            {
                ::timed_mod m{};
                short item{}; u_int until{};
                m.kind = (mod_kind)mods[at];
                memcpy(&item, mods.data() + at + 1, 2);
                memcpy(&until, mods.data() + at + 3, 4);
                m.item = item; m.until = until;
                if (m.until > now) this->timed_mods.push_back(m);
            }
        }
    }

    const std::vector<u_char> worn = this->mysql_select<std::vector<u_char>>("clothing");
    auto apply_clothing = [this, &worn]()
    {
        constexpr std::size_t SIZE = 4 + 10 * 2 + 4 + 4;
        u_int magic{};
        if (worn.size() < SIZE) return;
        memcpy(&magic, worn.data(), 4);
        if (magic != CLOTHING_MAGIC) return;
        for (std::size_t i = 0; i < this->clothing.size(); ++i)
        {
            short id{};
            memcpy(&id, worn.data() + 4 + i * 2, 2);
            const bool owned = id > 0 && std::ranges::any_of(this->slots, [id](const ::slot &s) { return s.id == id && s.count > 0; });
            this->clothing[i] = (owned && id_to_item(id).cloth_type == i) ? (float)id : 0.0f;
        }
        memcpy(&this->skin_color, worn.data() + 24, 4);
        memcpy(&this->hair_color, worn.data() + 28, 4);
        if (this->hair_color == HAIR_OLD_DEFAULT) this->hair_color = HAIR_NATURAL; // @note the old default was a yellow tint
        this->update_effects();

        /* Favourite items (starred): u16 count + i16 ids. They used to not be saved. */
        this->fav.clear();
        if (worn.size() >= SIZE + 2)
        {
            u_short n{};
            memcpy(&n, worn.data() + SIZE, 2);
            for (std::size_t k = 0; k < std::min<u_short>(n, 20) && SIZE + 2 + (k + 1) * 2 <= worn.size(); ++k)
            {
                short id{};
                memcpy(&id, worn.data() + SIZE + 2 + k * 2, 2);
                if (id > 0) this->fav.push_back(id);
            }
        }
    };

    const std::vector<u_char> blob = this->mysql_select<std::vector<u_char>>("inventory");

    constexpr std::size_t HEADER = sizeof(int) + sizeof(short);

    /*
      An empty column is NOT AN ERROR.

      An account whose inventory was never written (NULL) is a valid state: it
      means no items. The account counts as loaded, otherwise `persist` would never
      run again and the player could not accumulate anything.
    */
    if (blob.empty())
    {
        this->loaded = true;
        return;
    }

    if (blob.size() < HEADER)
    {
        std::fprintf(stderr, "[inventory] %s: record could not be read (%zu bytes) - kept the current inventory\n",
                     this->growid.c_str(), blob.size());
        return;
    }

    const u_char *u8 = blob.data();

    int slot_size{};
    short size{};
    std::size_t pos{};
    memcpy(&slot_size, u8 + pos, sizeof(int));   pos += sizeof(int);
    memcpy(&size,      u8 + pos, sizeof(short)); pos += sizeof(short);

    if (size < 0 || pos + (std::size_t)size * 4ull > blob.size())
    {
        std::fprintf(stderr, "[inventory] %s: corrupt record (%d slots, %zu bytes) - kept the current inventory\n",
                     this->growid.c_str(), (int)size, blob.size());
        return;
    }

    this->slot_size = slot_size;
    this->slots.resize(size);
    for (::slot &slot : this->slots)
    {
        memcpy(&slot.id,    u8 + pos, sizeof(short)); pos += sizeof(short);
        memcpy(&slot.count, u8 + pos, sizeof(short)); pos += sizeof(short);
    }

    apply_clothing();

    /* If we got this far the account really loaded - `persist` is safe now. */
    this->loaded = true;
}

::blob peer::serialize_inventory() const
{
    ::blob blob{};
    blob.i32(this->slot_size);
    blob.i16(this->slots.size());
    for (const ::slot &slot : this->slots)
    {
        blob.push_back(slot.to_blob());
    }
    return blob;
}

/**
 * Loads the account.
 *
 * THE PASSWORD IS VERIFIED. The original version did not verify it: for an
 * existing GrowID `exists()` returned true and the account was opened as it
 * was - that is, anyone who knew the name could get into that account. Since
 * the site has real balances, roles and a market, this is unacceptable.
 *
 * @param trusted true if the login came with the site's SIGNED token; the token
 *                already proves the account and carries no password.
 * @return true if the login was accepted.
 */
bool peer::load(const std::string &growid, const std::string &password, bool trusted)
{
    if (!this->exists(growid)) 
    {
        if (!trusted && password.empty()) return false;

        this->mysql_insert("growid", growid);
        this->mysql_update("password", password);

        this->slots.resize(3ull); // @note since it's pre-determined we don't need do peer::emplace, and less iteration
        this->slots[0ull] = ::slot{18, 1};   // @note Fist
        this->slots[1ull] = ::slot{32, 1};   // @note Wrench
        this->slots[2ull] = ::slot{9640, 1}; // @note My First World Lock
        this->mysql_update<std::vector<u_char>>("inventory", this->serialize_inventory().data());
        this->mysql_select_all();
        return true;
    }

    /*
      A COPY is required.

      Callers call it as `pPeer->load(pPeer->growid, pPeer->password, ...)`:
      the `password` parameter is a reference to the object's OWN member. The
      `mysql_select_all()` below overwrites the member with the value in the
      database and the reference changes along with it - so
      `this->password != password` compared itself with itself and always said
      "equal". The check existed but did nothing; a login with a wrong password was
      accepted.
    */
    const std::string supplied = password;

    this->mysql_select_all();

    if (!trusted)
    {
        /*
          Accounts without a password open ONLY with a token.

          The accounts created through the site token have an empty password;
          comparing empty with empty would let everyone in.
        */
        if (this->password.empty() || this->password != supplied) { this->loaded = false; return false; }
    }

    return true;
}

void peer::refresh_moderation()
{
    if (this->growid.empty()) return;

    this->banned_until = this->mysql_select<long long>("banned_until");
    this->muted_until  = this->mysql_select<long long>("muted_until");
    this->ban_reason   = this->mysql_select<std::string>("ban_reason");
}

bool peer::is_banned() const
{
    return this->banned_until < 0 || this->banned_until > (long long)std::time(nullptr);
}

bool peer::is_muted() const
{
    return this->muted_until < 0 || this->muted_until > (long long)std::time(nullptr);
}

bool peer::taped() const
{
    return this->is_muted() || this->duct_tape_until > std::time(nullptr);
}

void peer::persist()
{
    if (this->growid.empty() || !this->loaded) return;
    ::row_update row{ "peer", "growid" };
    this->collect = &row;
    this->persist_columns();
    this->collect = nullptr;
    /* The site reads the "when did they last play" information from here. */
    row.set("last_seen", (long long)std::time(nullptr));
    row.execute(this->growid);
}

std::optional<std::pair<::row_update, std::uint64_t>> peer::autosave_row()
{
    if (this->growid.empty() || !this->loaded) return std::nullopt;
    ::row_update row{ "peer", "growid" };
    this->collect = &row;
    this->persist_columns();
    this->collect = nullptr;
    const std::uint64_t fingerprint = row.fingerprint();
    const std::time_t now = std::time(nullptr);
    if (fingerprint == this->autosave_fingerprint && now - this->autosave_at < 60) return std::nullopt;
    row.set("last_seen", (long long)now);
    return std::make_pair(std::move(row), fingerprint);
}

void peer::autosaved(std::uint64_t fingerprint) noexcept
{
    this->autosave_fingerprint = fingerprint;
    this->autosave_at = std::time(nullptr);
}

void peer::persist_columns()
{
    if (this->growid.empty()) return;

    /*
      NOTHING IS WRITTEN WITHOUT BEING READ.

      If `load` failed, this object still carries the defaults: 0 gems, level 1,
      an empty inventory. Writing those over the record means wiping everything the
      player has - exactly this happened and Founder's 1588 gems and level 5 were
      reset in one login.
    */
    if (!this->loaded) return;

    this->mysql_update<std::vector<u_char>>("inventory", this->serialize_inventory().data());
    {
        ::blob worn{};
        worn.u32(CLOTHING_MAGIC);
        for (float cloth : this->clothing) worn.i16((short)cloth);
        worn.u32(this->skin_color);
        worn.u32(this->hair_color);
        worn.i16((short)std::min<std::size_t>(this->fav.size(), 20));
        for (std::size_t k = 0; k < std::min<std::size_t>(this->fav.size(), 20); ++k) worn.i16(this->fav[k]);
        this->mysql_update<std::vector<u_char>>("clothing", worn.data());
    }
    if (this->rift_set)
    {
        ::blob rift{};
        rift.u32(RIFT_MAGIC);
        for (const ::rift_look *look : { &this->rift_cape, &this->rift_wings })
        {
            rift.u32(look->flags);
            for (u_int c : look->colors) rift.u32(c);
            rift.u32(look->cycle);
        }
        this->mysql_update<std::vector<u_char>>("rift", rift.data());
    }
    {
        const long long now = (long long)std::time(nullptr);
        ::blob mods{};
        mods.u32(MODS_MAGIC);
        const auto active = std::ranges::count_if(this->timed_mods, [&](const ::timed_mod &m) { return m.until > now; });
        mods.i16((short)std::min<long>(active, 64));
        long written = 0;
        for (const ::timed_mod &m : this->timed_mods)
        {
            if (m.until <= now || written++ >= 64) continue;
            mods.u8((u_char)m.kind); mods.i16(m.item); mods.u32((u_int)m.until);
        }
        this->mysql_update<std::vector<u_char>>("mods", mods.data());
    }
    this->mysql_update<signed>("gems", this->gems);
    this->mysql_update("sub_until", this->sub_until);
    this->mysql_update("royal_until", this->royal_until);
    this->mysql_update("starter_pack_at", this->starter_pack_at);
    this->mysql_update<std::string>("store_once", this->store_once);
    this->mysql_update<std::string>("country_flag", country_flag(*this)); // @note /renderworld shows it for players who are offline
    this->mysql_update<signed>("premium_day", this->premium_day);
    this->mysql_update<signed>("pass_points", this->pass_points);
    this->mysql_update<signed>("pass_season", this->pass_season);
    this->mysql_update("pass_free", (long long)this->pass_free);
    this->mysql_update("pass_royal", (long long)this->pass_royal);
    this->mysql_update<signed>("pass_content", this->pass_content);
    this->mysql_update<signed>("royal_gems_day", this->royal_gems_day);
    {
        /* Time played: this session's whole minutes on top of the saved total (so the autosave writes at most once a minute for it) */
        ::player_profile saved = this->profile;
        if (this->session_started > 0) saved.played += std::max<long long>(0, (std::time(nullptr) - this->session_started) / 60 * 60);
        this->mysql_update<std::vector<u_char>>("profile", saved.encode());
    }
    this->mysql_update("wl_bank", this->wl_bank);
    this->mysql_update("lock_synced", this->lock_synced);
    this->mysql_update<signed>("level", this->level[0ull]);
    this->mysql_update<signed>("xp", this->level[1ull]);

    this->mysql_update<signed>("titles", this->titles);
    this->mysql_update<signed>("role_skin", this->role_skin);
    this->mysql_update<signed>("silent", 0); // @note clears the flag older versions saved
    this->mysql_update<signed>("quest_day", this->quest_day);
    this->mysql_update("home_world", this->home_world);
    this->mysql_update("life_goals", this->life.encode());

    if (!this->site_user_id.empty())
        this->mysql_update("site_user_id", this->site_user_id);

    /*
      The world lists are stored as text, one per line.

      Instead of inventing a binary format they were kept readable: the site side
      will read the same column too, a separator is enough.
    */
    std::string mine;
    for (const std::string &w : this->my_worlds)
        if (!w.empty()) mine += w + "\n";
    this->mysql_update("my_worlds", mine);

    std::string recent;
    for (const std::string &w : this->recent_worlds)
        if (!w.empty()) recent += w + "\n";
    this->mysql_update("recent_worlds", recent);

    std::string favs;
    for (const std::string &w : this->fav_worlds) favs += w + "\n";
    this->mysql_update("fav_worlds", favs);
}

peer::~peer()
{
    this->persist();
}

u_short peer::emplace(::slot slot) 
{
    if (auto it = std::ranges::find(this->slots, slot.id, &::slot::id); it != this->slots.end()) 
    {
        const u_short excess = std::max(0, (it->count + slot.count) - 200);
        it->count = std::min(it->count + slot.count, 200);
        if (it->count <= 0)
        {
            const ::item &item = id_to_item(it->id);
            if (item.cloth_type != clothing::NONE && this->clothing[item.cloth_type] == it->id) this->clothing[item.cloth_type] = 0;
            /*
              The slot of an item that ran out is DELETED. A slot with a count of 0 used to
              stay in the backpack and keep filling the capacity: the player could not get
              a new item into a backpack that looked empty.
            */
            anticheat::item_left(*this, it->id); // @note client requests right after this are desync, not forgery
            this->slots.erase(it);
        }
        return excess;
    }
    else if (slot.count > 0)
    {
        if (this->slots.size() >= (std::size_t)this->slot_size) return slot.count;
        /*
          The 200 limit applies to a new slot too.

          New items used to be added without a limit: a delivery of 350 sat in the
          backpack as 350, the client showed it as 200 and lost the difference. The
          excess is given back to the caller.
        */
        const short kept = std::min<short>(slot.count, 200);
        this->slots.emplace_back(::slot{ slot.id, kept }); // @note no such item in inventory, so we create a new entry.
        return (u_short)(slot.count - kept);
    }
    return 0;
}

void peer::add_xp(ENetEvent &event, u_short value) 
{
    value = premium_xp(*this, value); // @note subscribers' chance of double XP
    if (has_mod(*this, mod_kind::XP_FOOD) && RandomRange(0, 4) == 0) value = (u_short)std::min<int>(value * 2, 65535); // @note Eggs Benedict: 25% double XP
    if (has_mod(*this, mod_kind::TRIPLE_XP) && RandomRange(0, 10) == 0) value = (u_short)std::min<int>(value * 3, 65535); // @note Gingerbread Cookie: 10% triple XP
    if (std::ranges::find(this->clothing, (float)RING_OF_WISDOM) != this->clothing.end() && RandomRange(0, 10) == 0)
        value = (u_short)std::min<int>(value * 2, 65535); // @note Ring of Wisdom: "a 10% chance of getting double XP"
    u_short &lvl = this->level.front();
    u_short &xp = this->level.back() += value; // @note factor the new xp amount
    life::xp(event, value); // @note Life Goal "Earn XP"
    const u_short level_before = lvl;

    for (; lvl < 125; )
    {
        u_short xp_formula = 50 * (lvl * lvl + 2); // @author https://www.growtopiagame.com/forums/member/553046-kasete
        if (xp < xp_formula) break;

        xp -= xp_formula;
        lvl++;

        if (lvl == 50) 
        {
            if (modify_item_inventory(event, ::slot{1400, 1}) != 0) // @note Mini Growtopian
            {
                bridge::queue_item(*this, 1400, 1, "Level 50 reward");
                backpack_full(event, 1400, "It will be delivered when you make room.");
            }
            /* @todo based on account age give peer other items... */
        }
        if (lvl == 125) on::CountryState(event);
        send_varlist(event.peer, { "OnPlayerLeveledUp", lvl });

        /*
          The level-up burst used to go off at a fixed spot (1812, 1724) - far
          from the player - and only on their own screen. It is drawn on the
          player now (centre of the 32x32 character) for everyone in the world.
        */
        const std::string message = std::format("{} is now level {}!", chat_name(*this), lvl);
        const CL_Vec2f at{ this->pos.x + 16.0f, this->pos.y + 16.0f };
        if (this->netid != 0 && !this->recent_worlds.back().empty())
            peers(this->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &p) {
                const ::peer *viewer = static_cast<::peer*>(p.data);
                if (!viewer || hidden_from(*this, *viewer)) return;
                send_varlist(&p, { "OnParticleEffect", 46u, at, 0.0f, 0.0f });
                send_varlist(&p, { "OnTalkBubble", this->netid, message, 0u });
                on::ConsoleMessage(&p, message);
            });
        else
        {
            send_varlist(event.peer, { "OnTalkBubble", this->netid, message, 0u });
            on::ConsoleMessage(event.peer, message);
        }
    }
    if (lvl != level_before) check_achievements(*event.peer); // @note Ding!, Long Time Fan, Obsessive Growtopian
}

/*
  DOUBLE JUMP (Growtopia "Double Jump" mod).

  The client learns about double jump from the 0x02 flag in the character state
  (SET_CHARACTER_STATE). Which items give this mod comes from the list on the
  Growtopia wiki (database/playmods.hpp): besides wings there are capes, mounts,
  auras, necklaces and hats. It does not matter which slot they are worn in.
*/
static bool gives_double_jump(const ::peer &p)
{
    for (float cloth : p.clothing)
        if (cloth > 0 && double_jump_item((int)cloth)) return true;
    return false;
}

void peer::update_effects()
{
    if (gives_double_jump(*this)) this->state |= S_DOUBLE_JUMP;
    else this->state &= ~S_DOUBLE_JUMP;

    this->punch_effect = 0;
    for (float cloth : this->clothing)
    {
        u_char punch_id = get_punch_id((u_int)cloth);
        if (punch_id != 0) // @note an actual change rather than no effect.
            this->punch_effect = punch_id;
    }
    /*
      The weapon in the hand decides the punch. A hand item drawn by an
      ItemRenderer (Ash's Blade, Fusion Blades, Dragonhunter's Blade...) with no
      effect of its own in the table punches with effect 237 - the one the
      client hands to the item's renderer (Growing Guardian Armor, Comida
      Crusher... carry it too): the renderer plays its swing, slash and hit
      flash only while the avatar's punch effect is that number (traced in the
      5.61 client: the renderer's PUNCH action needs it). With 0 the blades
      stood still; a worn effect (Focused Eyes' laser) must not replace it either.
    */
    if (this->hand_owns_punch())
    {
        const u_int hand = (u_int)this->clothing[clothing::HAND];
        const u_char own = get_punch_id(hand);
        this->punch_effect = own != 0 ? own : (id_to_item((u_short)hand).renderer ? RENDERER_PUNCH : 0);
    }
}

bool peer::hand_owns_punch() const
{
    const int hand = (int)this->clothing[clothing::HAND];
    return hand > 0 && (get_punch_id((u_int)hand) != 0 || id_to_item((u_short)hand).renderer);
}

ENetHost *host;

int visible_in_world(const std::string &world, const ::peer &viewer)
{
    int n = 0;
    peers(world, PEER_SAME_WORLD, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other && other != &viewer && !hidden_from(*other, viewer)) ++n;
    });
    return n;
}

int visible_online(const ::peer &viewer)
{
    int n = 0;
    peers("", PEER_ALL, [&](ENetPeer &p) {
        const ::peer *other = static_cast<::peer*>(p.data);
        if (other && !other->growid.empty() && !unlisted_for(*other, viewer)) ++n;
    });
    return n;
}

bool conceals(const ENetPeer &recipient, int netid)
{
    if (netid <= 0 || !host) return false;
    const ::peer *viewer = static_cast<const ::peer*>(recipient.data);
    if (!viewer || viewer->netid == 0 || viewer->netid == netid) return false;

    /* netids are per world: look for the owner of this one in the viewer's world */
    for (const ENetPeer &p : std::span(host->peers, host->peerCount))
    {
        if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;
        const ::peer *subject = static_cast<const ::peer*>(p.data);
        if (subject->netid == netid && subject->recent_worlds.back() == viewer->recent_worlds.back())
            return hidden_from(*subject, *viewer);
    }
    return false;
}

std::vector<ENetPeer*> peers(const std::string &world, peer_condition condition, std::function<void(ENetPeer&)> fun)
{
    std::vector<ENetPeer*> _peers{};
    _peers.reserve(host->peerCount);

    for (ENetPeer &peer : std::span(host->peers, host->peerCount))
        if (peer.state == ENET_PEER_STATE_CONNECTED)
        {
            if (condition == peer_condition::PEER_SAME_WORLD)
            {
                ::peer *pOthers = static_cast<::peer*>(peer.data);
                if (pOthers->netid == 0 || (pOthers->recent_worlds.back() != world)) continue;
            }
            fun(peer);
            _peers.push_back(&peer);
        }

    return _peers;
}

void safe_disconnect_peers(int code)
{
    peers("", peer_condition::PEER_ALL, [](ENetPeer &p) { enet_peer_disconnect(&p, 0); });
    enet_host_flush(host);
    
    enet_host_destroy(host);
    host = nullptr; // @todo clean this up better
    enet_deinitialize();
}

gamePacket make_gamePacket(const enet_uint8 *data) 
{
    const int   *i32   = reinterpret_cast<const int*>(data);
    const u_int *u32 = reinterpret_cast<const u_int*>(data);
    const float *f32 = reinterpret_cast<const float*>(data);

    return gamePacket{
        .type  = i32[1],
        .netid = i32[2],
        .uid   = i32[3],
        .state = i32[4],
        .count = f32[5],
        .id    = i32[6],
        .pos   = ::pos{f32[7], f32[8]},
        .speed = ::pos{f32[9], f32[10]},
        .idk   = f32[11],
        .punch = ::pos{i32[12], i32[13]},
        .size  = u32[14]
    };
}

::blob compress_state(const gamePacket &gamePacket) 
{
    ::blob blob{};
    
    blob.i32(gamePacket.packet_create);
    blob.i32(gamePacket.type);
    blob.i32(gamePacket.netid);
    blob.i32(gamePacket.uid);
    blob.i32(gamePacket.state);
    blob.f32(gamePacket.count);
    blob.i32(gamePacket.id);
    blob.f32(gamePacket.pos.x);
    blob.f32(gamePacket.pos.y);
    blob.f32(gamePacket.speed.x);
    blob.f32(gamePacket.speed.y);
    blob.f32(gamePacket.idk);
    blob.i32(gamePacket.punch.x);
    blob.i32(gamePacket.punch.y);
    blob.i32(gamePacket.size);

    return blob;
}

void send_inventory_state(ENetEvent &event)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);

    ::blob blob = compress_state(::gamePacket{
        .type = 0x09, // @note PACKET_SEND_INVENTORY_STATE
        .netid = pPeer->netid,
        .state = state::S_EXTENDED
    });
    blob.u8(0x01); // @note enable flag for big backpack

    /*
      The client reads each slot as u16 item, u8 count, u8 flags - flag 0x01
      marks a worn item (the tick and frame in the backpack). The stored form
      (serialize_inventory: u16 count) sent here cleared those marks every time
      the backpack was sent again, while the items were still worn.
    */
    blob.i32(pPeer->slot_size);
    blob.i16((short)pPeer->slots.size());
    for (const ::slot &slot : pPeer->slots)
    {
        const bool worn = slot.id > 0 && std::ranges::any_of(pPeer->clothing, [&](float c) { return (short)c == slot.id; });
        blob.i16(slot.id);
        blob.u8((u_char)std::clamp<int>(slot.count, 0, 255));
        blob.u8(worn ? 0x01 : 0x00);
    }

    ENetPacket *packet = enet_packet_create(blob.data().data(), blob.size(), ENET_PACKET_FLAG_RELIABLE);
	if (enet_peer_send(event.peer, 0, packet)) enet_packet_destroy(packet);
}
