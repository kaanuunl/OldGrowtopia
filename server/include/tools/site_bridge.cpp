#include "pch.hpp"
#include "action/dialog_return/world_settings.hpp"
#include "tools/anticheat.hpp"
#include "tools/security.hpp"
#include "tools/public_chat.hpp"
#include "database/db_async.hpp"
#include "tools/purchase_fx.hpp"
#include "tools/market_price.hpp"
#include "commands/invis.hpp"
#include "automate/events.hpp"
#include "automate/holiday.hpp"
#include "tools/social.hpp"
#include "action/dialog_return/achievements.hpp"

#include <cstdlib>
#include <ctime>
#include <limits>

#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetBux.hpp"
#include "onVariant/NameChanged.hpp"
#include "onVariant/SetClothing.hpp"
#include "tools/site_role.hpp"

#include "site_bridge.hpp"

namespace
{
    /** Heartbeat interval. The site says "offline" after THREE TIMES this much silence. */
    constexpr std::time_t BEAT_INTERVAL = 5;
    constexpr std::size_t PLAYER_SLICE = 64, WORLD_SLICE = 4; // @note rows written per pass of the game loop by the autosaves

    std::time_t last_tick{};

    std::time_t now() { return std::time(nullptr); }

    /**
     * Quote escaping.
     *
     * Queries in this file are built as text (not prepared statements):
     * they are all one-line bulk operations, and `hStmt` makes a separate
     * round trip for each column. Everything that touches the name MUST go
     * through HERE - the player chooses the GrowID.
     */
    std::string esc(const std::string &text)
    {
        std::string out(text.size() * 2ull + 1ull, '\0');
        const u_long length = mysql_real_escape_string(db, out.data(), text.c_str(), (u_long)text.size());
        out.resize(length);
        return out;
    }

    /** Peers that are in the game (login completed). */
    std::vector<ENetPeer*> logged_in()
    {
        std::vector<ENetPeer*> out{};
        for (ENetPeer &p : std::span(host->peers, host->peerCount))
        {
            if (p.state != ENET_PEER_STATE_CONNECTED || !p.data) continue;

            ::peer *pPeer = static_cast<::peer*>(p.data);
            if (!pPeer->authenticated || pPeer->growid.empty()) continue;

            out.push_back(&p);
        }
        return out;
    }

    /**
     * Heartbeat.
     *
     * The site answers "is the game up?" from here. It used to look at its own
     * table; since the C++ server never wrote there, the status page showed
     * "offline" even while the game was running.
     */
    void beat(bool running, int players)
    {
        /*
          ON THE BACKGROUND WRITER (database/db_async.hpp). The game never reads
          this row back; written on the game loop it stalled with the VPS's disk
          and froze the game for seconds (live logs, 2026-11-18..20).

          COUNT(*) walks the whole world table (every row carries its blobs):
          the figure only feeds the site's status page, so it is refreshed once
          a minute - on the writer too.
        */
        static std::time_t counted_at = 0;
        const bool count = running && now() - counted_at >= 60;
        if (count) counted_at = now();
        const long long at = (long long)now();
        db_async::post([running, players, count, at](MYSQL *c)
        {
            static long long world_count = 0; // @note the writer's own (one thread runs the jobs)
            if (!running) world_count = 0;
            else if (count && !mysql_query(c, "SELECT COUNT(*) FROM world"))
                if (MYSQL_RES *result = mysql_store_result(c))
                {
                    if (MYSQL_ROW row = mysql_fetch_row(result); row && row[0]) world_count = std::atoll(row[0]);
                    mysql_free_result(result);
                }
            mysql_query(c, std::format(
                "INSERT INTO server_status (id, running, players, worlds, beat_at) "
                "VALUES (1, {}, {}, {}, {}) "
                "ON DUPLICATE KEY UPDATE running = VALUES(running), players = VALUES(players), "
                "worlds = VALUES(worlds), beat_at = VALUES(beat_at)",
                running ? 1 : 0, players, world_count, at).c_str());
        });
    }

    /**
     * Who is where.
     *
     * The admin panel builds its "currently in the game" list from these
     * columns. The world a player was in used to be kept only in MEMORY; the
     * site could not see it anywhere.
     */
    void mark_presence(const std::vector<ENetPeer*> &online)
    {
        const long long moment = (long long)now();

        /*
          ONE statement for everyone. It used to be one UPDATE (and one disk
          flush) per online player every 5 seconds - with a full server the
          beat alone held the game loop for a good part of a second.
        */
        std::string hidden{}, shown{}, worlds_case{};
        for (ENetPeer *p : online)
        {
            ::peer *pPeer = static_cast<::peer*>(p->data);
            const std::string name = std::format("'{}'", esc(pPeer->growid));

            /* /invis staff look offline on the site (friends, online lists, last seen) */
            if (pPeer->silent)
            {
                hidden += (hidden.empty() ? "" : ",") + name;
                continue;
            }

            /* If not in a world (in the menu/loading), the world name is written as empty; a Signal Jammer hides it */
            std::string world = (pPeer->netid != 0) ? pPeer->recent_worlds.back() : std::string{};
            if (!world.empty())
                if (auto w = std::ranges::find(worlds, world, &::world::name); w != worlds.end() && world_jammed(*w)) world = "JAMMED!";

            shown += (shown.empty() ? "" : ",") + name;
            worlds_case += std::format(" WHEN {} THEN {}", name, world.empty() ? std::string{"NULL"} : std::format("'{}'", esc(world)));
        }
        if (!hidden.empty())
            mysql_query(db, std::format("UPDATE peer SET online = 0, current_world = NULL WHERE growid IN ({})", hidden).c_str());
        if (!shown.empty())
            mysql_query(db, std::format("UPDATE peer SET online = 1, last_seen = {}, current_world = CASE growid{} END WHERE growid IN ({})",
                moment, worlds_case, shown).c_str());
    }

    /*
      PER-STEP TIMING of the bridge tick. A tick that holds the game loop
      (it once took 35 seconds in a test run) now says which step it was.
    */
    class step_timer
    {
    public:
        void mark(const char *step)
        {
            const auto t = std::chrono::steady_clock::now();
            const long long ms = std::chrono::duration_cast<std::chrono::milliseconds>(t - last).count();
            if (ms >= 50) std::printf("[slow] bridge step %s took %lld ms\n", step, ms);
            last = t;
        }
    private:
        std::chrono::steady_clock::time_point last{ std::chrono::steady_clock::now() };
    };

    /**
     * REFRESH bans and mutes.
     *
     * One query: the rows of everyone in the game are read at once. Asking
     * separately for each player meant hundreds of round trips per minute.
     */
    void enforce_moderation(const std::vector<ENetPeer*> &online)
    {
        if (online.empty()) return;

        std::string list{};
        for (ENetPeer *p : online)
        {
            ::peer *pPeer = static_cast<::peer*>(p->data);
            if (!list.empty()) list += ',';
            list += std::format("'{}'", esc(pPeer->growid));
        }

        const std::string query = std::format(
            "SELECT growid, banned_until, muted_until, IFNULL(ban_reason, ''), role, supporter "
            "FROM peer WHERE growid IN ({})", list
        );
        if (mysql_query(db, query.c_str())) return;

        MYSQL_RES *result = mysql_store_result(db);
        if (!result) return;

        while (MYSQL_ROW row = mysql_fetch_row(result))
        {
            if (!row[0]) continue;

            const std::string growid = row[0];
            const long long banned = row[1] ? std::strtoll(row[1], nullptr, 10) : 0;
            const long long muted  = row[2] ? std::strtoll(row[2], nullptr, 10) : 0;

            for (ENetPeer *p : online)
            {
                ::peer *pPeer = static_cast<::peer*>(p->data);
                if (pPeer->growid != growid) continue;

                const int role = row[4] ? std::clamp(atoi(row[4]), 0, (int)FOUNDER) : 0;
                if (pPeer->role != role) {
                    pPeer->role = role;
                    pPeer->site_role = role >= FOUNDER ? "FOUNDER" : role == DEVELOPER ? "DEVELOPER" : role == MODERATOR ? "ADMIN" : "PLAYER";
                    auto w = std::ranges::find(worlds, pPeer->recent_worlds.back(), &::world::name);
                    pPeer->display_growid = display_name_in(*pPeer, w == worlds.end() ? nullptr : &*w);
                    if (role < MODERATOR) {
                        pPeer->state &= ~S_GHOST;
                        set_invisible(*p, false); // re-spawn for players who lost this avatar on /invis
                        if (pPeer->netid) peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &other) {
                            const ::peer *subject = static_cast<::peer*>(other.data);
                            if (subject && hidden_from(*subject, *pPeer))
                                send_varlist(p, {"OnRemove", std::format("netID|{}\n", subject->netid), std::format("pId|{}\n", subject->user_id)});
                        });
                    }
                    ENetEvent event{.peer = p};
                    on::NameChanged(event);
                    if (pPeer->netid && !pPeer->recent_worlds.back().empty()) {
                        // OnSpawn initializes these client role fields. Name and
                        // character-state updates do not change them afterwards.
                        // OnDataConfig updates the same fields used by native
                        // staff controls, including the PC Move Down hotkey row.
                        peers(pPeer->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &target) {
                            const ::peer *viewer = static_cast<::peer*>(target.data);
                            if (!viewer || hidden_from(*pPeer, *viewer)) return;
                            send_varlist(&target, {"OnDataConfig", static_cast<u_int>(role >= MODERATOR),
                                static_cast<u_int>(role >= DEVELOPER)}, pPeer->netid);
                        });
                    }
                    if (pPeer->netid) on::SetClothing(*p);
                    on::SetBux(event);      // @note Super Supporter follows the staff role
                    on::SkinUnlocks(*p);
                }
                /* Supporter status from the website (an OldToken top-up was approved): the client's flags and skins follow at once */
                if (const u_char paid = (u_char)(row[5] ? std::clamp(atoi(row[5]), 0, 2) : 0); paid != pPeer->supporter_paid)
                {
                    const int before = supporter_tier(*pPeer);
                    pPeer->supporter_paid = paid;
                    const int after = supporter_tier(*pPeer);
                    if (after != before)
                    {
                        ENetEvent event{.peer = p};
                        on::SetBux(event);
                        on::SkinUnlocks(*p);
                        if (after > before)
                        {
                            on::ConsoleMessage(p, after >= SUPER_SUPPORTER
                                ? "`5You are now a `9Super Supporter``! Thank you for supporting OldGrowtopia - /warp, cheaper broadcasts and more skin colours are yours.``"
                                : "`5You are now a `2Supporter``! Thank you for supporting OldGrowtopia - cheaper broadcasts and more skin colours are yours.``");
                            check_achievements(*p);
                        }
                    }
                }
                pPeer->banned_until = banned;
                pPeer->muted_until  = muted;
                pPeer->ban_reason   = row[3] ? row[3] : "";

                if (pPeer->is_banned())
                    security_present_ban(*p, pPeer->banned_until, pPeer->ban_reason); // @note banned on the website while playing
                break;
            }
        }
        mysql_free_result(result);
    }
}

namespace { void poll_control(const std::vector<ENetPeer*> &online); }

void bridge::boot()
{
    /*
      Cleanup after a crash.

      The `online` column is reset on a clean exit; if the server crashed,
      everyone stayed shown as "in the game" forever.
    */
    mysql_query(db, "UPDATE peer SET online = 0, current_world = NULL");
    beat(true, 0);
    poll_control({}); // @note so the maintenance state is known before the first login
    security_refresh(true); // @note seed anti-cheat rules and load the website's policy before the first login
}

void bridge::shutdown()
{
    public_chat::tick(true);
    mysql_query(db, "UPDATE peer SET online = 0, current_world = NULL");
    beat(false, 0);
    db_async::stop(); // @note the last chat lines and "stopped" reach the database before the connection closes
}

void bridge::set_online(const std::string &growid, bool online)
{
    if (growid.empty()) return;

    /* On exit the world they were in is cleared too - so no ghost stays in the panel. */
    const std::string query = std::format(
        "UPDATE peer SET online = {}, last_seen = {}{} WHERE growid = '{}'",
        online ? 1 : 0, (long long)now(),
        online ? "" : ", current_world = NULL",
        esc(growid)
    );
    mysql_query(db, query.c_str());
}

int bridge::apply_grants(ENetPeer &peer)
{
    ::peer *pPeer = static_cast<::peer*>(peer.data);
    if (!pPeer || pPeer->growid.empty()) return 0;
    db_transaction tx;
    if (!tx) return 0;
    const auto before_slots = pPeer->slots;
    const auto before_clothing = pPeer->clothing;
    const int before_gems = pPeer->gems;

    /*
      CLAIM FIRST, THEN APPLY.

      The site can cancel a pending row (when a market listing is closed
      before it was taken into escrow): it turns the row with `applied_at = 0`
      into `-1`. The server used to read the row and apply it, then mark it
      "applied"; if the site cancelled in between, the item had been taken but
      the site counted it as cancelled - the item vanished. Now the rows are
      claimed in a SINGLE statement (`result = 9`); the site can cancel only
      an unclaimed row.
    */
    const long long claim = (long long)now();
    if (mysql_query(db, std::format(
        "UPDATE grant_queue SET applied_at = {}, result = 9 WHERE growid = '{}' AND applied_at = 0",
        claim, esc(pPeer->growid)
    ).c_str())) return 0;
    if (mysql_affected_rows(db) == 0) return 0;

    const std::string query = std::format(
        "SELECT id, gems, item_id, item_count, IFNULL(reason, ''), IFNULL(ref, '') "
        "FROM grant_queue WHERE growid = '{}' AND applied_at = {} AND result = 9 ORDER BY id",
        esc(pPeer->growid), claim
    );
    if (mysql_query(db, query.c_str())) return 0;

    MYSQL_RES *result = mysql_store_result(db);
    if (!result) return 0;

    std::string ok_ids{};
    std::string failed_ids{};
    std::vector<std::string> notes{};
    /** Items that did not fit in the backpack - rows to be written back to the queue. */
    std::vector<std::string> requeued{};
    int gems_added = 0;
    bool sql_ok = true;
    std::vector<std::pair<int, int>> effects;

    const auto mark = [](std::string &list, long long id) {
        if (!list.empty()) list += ',';
        list += std::to_string(id);
    };
    const auto requeue = [&](int item_id, int count, const std::string &why, const std::string &ref) {
        requeued.emplace_back(std::format(
            "('{}', 0, {}, {}, {}, {}, {})",
            esc(pPeer->growid), item_id, count,
            why.empty() ? std::string{"NULL"} : std::format("'{}'", esc(why)),
            (long long)now(),
            ref.empty() ? std::string{"NULL"} : std::format("'{}'", esc(ref))
        ));
    };

    while (MYSQL_ROW row = mysql_fetch_row(result))
    {
        const long long id    = row[0] ? std::strtoll(row[0], nullptr, 10) : 0;
        const int gems        = row[1] ? std::atoi(row[1]) : 0;
        const int item_id     = row[2] ? std::atoi(row[2]) : 0;
        const int item_count  = row[3] ? std::atoi(row[3]) : 0;
        const std::string why = row[4] ? row[4] : "";
        const std::string ref = row[5] ? row[5] : "";

        /*
          NEGATIVE COUNT: market escrow.

          When a seller opens a listing the item is taken from their backpack;
          when it sells it is delivered to the buyer, when it is cancelled it
          is delivered back to the seller. An untradeable item (fist, wrench,
          "My First World Lock"...) or an item the backpack does not hold in
          sufficient quantity is NOT taken - the row becomes "could not be
          applied" and the site closes the listing. This way an item that does
          not exist cannot be sold and duplicated.
        */
        if (item_id > 0 && item_count < 0)
        {
            const int take = -item_count;
            const ::item &info = id_to_item((u_short)item_id);
            auto it = std::ranges::find(pPeer->slots, (short)item_id, &::slot::id);

            if ((info.cat & CAT_UNTRADEABLE) || it == pPeer->slots.end() || it->count < take)
            {
                mark(failed_ids, id);
                notes.emplace_back(std::format("`4{} {} could not go into market escrow`` (not in your backpack or untradeable)", take, info.raw_name));
                continue;
            }

            pPeer->emplace(::slot{ (short)item_id, (short)-take });
            std::erase_if(pPeer->slots, [pPeer](const ::slot &s) {
                if (s.count > 0) return false;
                anticheat::item_left(*pPeer, s.id);
                return true;
            });
            notes.emplace_back(std::format("`o{} {} moved into market escrow``", take, info.raw_name));
            mark(ok_ids, id);
            continue;
        }

        if (gems != 0)
        {
            const long long balance = (long long)pPeer->gems + gems;
            if (balance < 0 || balance > std::numeric_limits<int>::max()) { mark(failed_ids, id); continue; }
            pPeer->gems = (int)balance;
            gems_added += gems;
        }
        if (item_id > 0 && item_count > 0)
        {
            /*
              A backpack holds at most 200 of an item; a new item also needs
              a free slot. The part that does not fit is written back to the
              queue and delivered when room frees up - a purchased item does
              not evaporate.
            */
            const bool owned = std::ranges::find(pPeer->slots, (short)item_id, &::slot::id) != pPeer->slots.end();
            if (!owned && (int)pPeer->slots.size() >= pPeer->slot_size)
            {
                requeue(item_id, item_count, why, ref);
            }
            else
            {
                const int first = std::min(item_count, 200);
                const u_short excess = pPeer->emplace(::slot{ (short)item_id, (short)first });
                const int delivered = first - (int)excess;
                const int left = item_count - delivered;

                if (delivered > 0)
                {
                    notes.emplace_back(std::format("`w{} {}``", delivered, id_to_item((u_short)item_id).raw_name));
                    effects.emplace_back(item_id, delivered);
                }
                if (left > 0)
                    requeue(item_id, left, why, ref);
            }
        }
        if (!why.empty() && (gems != 0 || item_id <= 0))
            notes.emplace_back(std::format("`o{}``", why));

        mark(ok_ids, id);
    }
    mysql_free_result(result);

    if (!ok_ids.empty())
        sql_ok &= mysql_query(db, std::format("UPDATE grant_queue SET result = 1 WHERE id IN ({})", ok_ids).c_str()) == 0;
    if (!failed_ids.empty())
        sql_ok &= mysql_query(db, std::format("UPDATE grant_queue SET result = 2 WHERE id IN ({})", failed_ids).c_str()) == 0;

    /* Items that did not fit wait in the queue again. */
    long long requeued_up_to = 0;
    if (!requeued.empty())
    {
        const bool inserted = mysql_query(db, std::format(
            "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES {}",
            join(requeued, ", ")
        ).c_str()) == 0;
        sql_ok &= inserted;
        if (inserted) requeued_up_to = (long long)mysql_insert_id(db) + (long long)requeued.size() - 1; // @note a multi-row insert gets consecutive ids
        ENetEvent ev{ .peer = &peer };
        backpack_full(ev, 0, "A delivery is waiting for you - make room and it arrives by itself.", 60'000); // @note once a minute at most
    }

    /*
      MEMORY first, then the record.

      While the player is online, `persist` writes the memory to disk on exit;
      if we wrote the delivery to the record without applying it to memory, it
      was taken back on exit.
    */
    pPeer->gems = std::clamp(pPeer->gems, 0, std::numeric_limits<signed>::max());
    pPeer->persist();
    if (!sql_ok || !tx.commit()) {
        pPeer->slots = before_slots; pPeer->clothing = before_clothing; pPeer->gems = before_gems;
        return 0;
    }
    /*
      What didn't fit is not offered again every second (deliver_pending polls
      that often): only once the backpack changes, a new delivery arrives, or
      a minute has passed.
    */
    if (requeued_up_to > 0)
    {
        pPeer->grant_retry_id = requeued_up_to;
        pPeer->grant_retry_bag = backpack_print(*pPeer);
        pPeer->grant_retry_ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count() + 60'000;
    }
    else pPeer->grant_retry_ms = 0;

    ENetEvent event{};
    event.peer = &peer;
    on::SetBux(event);
    send_inventory_state(event);
    for (const auto &[id, count] : effects) purchase_effect(peer, id, count);
    if (gems_added > 0) purchase_effect(peer, 112, gems_added);
    if (!ok_ids.empty()) security_record(peer, "WEBSITE_DELIVERY", std::format("grant_ids={}; gems={}; item_stacks={}", ok_ids, gems_added, effects.size()), true);

    if (gems_added != 0)
        notes.emplace_back(std::format("`2+{} gems``", gems_added));

    /*
      Notify only if something REALLY arrived.

      Printing an empty "delivery" line every ten seconds to a player with a
      full backpack would clutter the chat.
    */
    if (!notes.empty())
    {
        on::ConsoleMessage(&peer, std::format(
            "`oDelivered from the website:`` {}", join(notes, ", ")
        ));
    }

    const std::string all = ok_ids + (ok_ids.empty() || failed_ids.empty() ? "" : ",") + failed_ids;
    return all.empty() ? 0 : (int)std::ranges::count(all, ',') + 1;
}

/* ------------------------------ one lock wallet ------------------------------ */

namespace
{
    constexpr short SYNC_WL = 242, SYNC_DL = 1796, SYNC_BGL = 7188;

    long long held(const ::peer &p, short id)
    {
        long long n = 0;
        for (const ::slot &s : p.slots) if (s.id == id) n += s.count;
        return n;
    }

    long long lock_value(const ::peer &p)
    {
        return held(p, SYNC_WL) + held(p, SYNC_DL) * 100 + held(p, SYNC_BGL) * 10'000;
    }

    /* Adds or removes `count` of a lock (a slot holds at most 200; peer::emplace removes an emptied slot) */
    void put_lock(::peer &p, short id, int count)
    {
        if (count != 0) p.emplace(::slot{ id, (short)count });
    }

    /* How many more of a lock fit (200 a slot, a new lock needs a free slot) */
    int room_for(const ::peer &p, short id)
    {
        const auto it = std::ranges::find(p.slots, id, &::slot::id);
        if (it != p.slots.end()) return std::max(0, 200 - (int)it->count);
        return (int)p.slots.size() < p.slot_size ? 200 : 0;
    }

    /* Gives up to `wls` as Blue Gem, Diamond and World Locks; returns the value given */
    long long give_value(::peer &p, long long wls)
    {
        long long given = 0;
        for (const auto [id, worth] : { std::pair<short, long long>{ SYNC_BGL, 10'000 }, { SYNC_DL, 100 }, { SYNC_WL, 1 } })
        {
            const long long want = (wls - given) / worth;
            const int n = (int)std::min<long long>(want, room_for(p, id));
            if (n <= 0) continue;
            put_lock(p, id, n);
            given += n * worth;
        }
        return given;
    }

    /*
      Takes `wls` worth of locks: World Locks first, then Diamond and Blue Gem Locks, the change given
      back. All or nothing: returns false (backpack untouched) when the value or the change is missing.
    */
    bool take_value(::peer &p, long long wls)
    {
        if (wls <= 0) return true;
        const long long wl = held(p, SYNC_WL), dl = held(p, SYNC_DL), bgl = held(p, SYNC_BGL);
        if (wl + dl * 100 + bgl * 10'000 < wls) return false;
        const auto before = p.slots;
        const long long take_wl = std::min(wl, wls);
        long long left = wls - take_wl;
        const long long take_dl = std::min(dl, (left + 99) / 100);
        left = std::max(0ll, left - take_dl * 100);
        const long long take_bgl = std::min(bgl, (left + 9'999) / 10'000);
        const long long change = take_wl + take_dl * 100 + take_bgl * 10'000 - wls;
        put_lock(p, SYNC_WL, (int)-take_wl);
        put_lock(p, SYNC_DL, (int)-take_dl);
        put_lock(p, SYNC_BGL, (int)-take_bgl);
        if (change > 0 && give_value(p, change) != change)
        {
            p.slots = before;
            return false;
        }
        return true;
    }

    std::string wl_text(long long wls)
    {
        const long long bgl = wls / 10'000, dl = wls % 10'000 / 100, wl = wls % 100;
        std::string out{};
        if (bgl) out += std::format("{} BGL ", bgl);
        if (dl) out += std::format("{} DL ", dl);
        if (wl || out.empty()) out += std::format("{} WL ", wl);
        out.pop_back();
        return out;
    }
}

/*
  ONE LOCK WALLET: the World/Diamond/Blue Gem Locks in the backpack and the website's World Lock
  balance are the same money (src/lib/lock-sync.ts is the website's half).

    website -> game   every change of the website balance (chance games, market, OldToken exchange)
                      is a `lock_sync` row; it is applied to the backpack here, within a second of the
                      player being in a world. A loss the backpack cannot cover waits as a debt and is
                      taken from the next locks (`strict` rows - a bet placed while in the game - are
                      all or nothing: the website waits for the answer before the round is played).
    game -> website   whenever the backpack's lock value moves away from `lock_synced` (trade, drop,
                      pick up, store, vending, world lock...), the difference is a `lock_moves` row the
                      website adds to the balance. The first time (`lock_synced` = -1) the whole backpack
                      is reported, which merges the two balances.

  The move rows, `lock_synced` and the backpack are written in ONE transaction: after a crash the
  record and the reports still agree (a rolled-back backpack is reported again as a difference).
*/
void bridge::sync_locks(ENetPeer &peer, bool pending, bool urgent)
{
    ::peer *pPeer = static_cast<::peer*>(peer.data);
    if (!pPeer || pPeer->growid.empty() || pPeer->netid == 0 || !pPeer->loaded) return;
    if (pPeer->trade_with != 0) return; // @note never under an open trade offer
    const long long ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    if (pending && !urgent && pPeer->lock_retry_ms > ms) pending = false;
    const long long value = lock_value(*pPeer);
    if (!pending && pPeer->lock_synced == value) return;

    db_transaction tx;
    if (!tx) return;
    const auto before_slots = pPeer->slots;
    const long long before_synced = pPeer->lock_synced;
    const std::string who = esc(pPeer->growid);
    bool sql_ok = true;

    /* 1. the backpack's own changes go to the website first */
    const long long moved = pPeer->lock_synced < 0 ? value : value - pPeer->lock_synced;
    if (moved != 0)
        sql_ok &= mysql_query(db, std::format("INSERT INTO lock_moves (growid, delta, created_at) VALUES ('{}', {}, {})", who, moved, (long long)now()).c_str()) == 0;
    pPeer->lock_synced = value;

    /* 2. then the website's changes come into the backpack */
    long long net = 0;
    bool stuck = false, touched = false;
    if (pending && sql_ok)
    {
        const long long claim = (long long)now();
        sql_ok &= mysql_query(db, std::format("UPDATE lock_sync SET applied_at = {}, result = 9 WHERE growid = '{}' AND applied_at = 0", claim, who).c_str()) == 0;
        std::vector<std::array<long long, 3>> claimed{};
        if (sql_ok && mysql_query(db, std::format("SELECT id, delta, strict FROM lock_sync WHERE growid = '{}' AND applied_at = {} AND result = 9 ORDER BY id", who, claim).c_str()) == 0)
        {
            if (MYSQL_RES *res = mysql_store_result(db))
            {
                while (MYSQL_ROW row = mysql_fetch_row(res))
                    claimed.push_back({ row[0] ? std::atoll(row[0]) : 0, row[1] ? std::atoll(row[1]) : 0, row[2] ? std::atoll(row[2]) : 0 });
                mysql_free_result(res);
            }
        }
        for (const auto &[id, delta, strict] : claimed)
        {
            long long applied = 0;
            int result = 1;
            if (delta > 0)
            {
                applied = give_value(*pPeer, delta);
                if (applied == 0)
                {
                    /*
                      Nothing fits (a backpack holds at most 200 of each lock): the row simply waits as it
                      is, in the vault. It used to be replaced by a new row on every retry - a fresh row
                      every 15 seconds for as long as the backpack stayed full.
                    */
                    sql_ok &= mysql_query(db, std::format("UPDATE lock_sync SET applied_at = 0, result = 0 WHERE id = {}", id).c_str()) == 0;
                    stuck = true;
                    continue;
                }
                if (applied < delta)
                {
                    /* What does not fit waits for room (a new row; this one records what arrived) */
                    sql_ok &= mysql_query(db, std::format("INSERT INTO lock_sync (growid, delta, created_at) VALUES ('{}', {}, {})", who, delta - applied, (long long)now()).c_str()) == 0;
                    stuck = true;
                }
            }
            else if (delta < 0)
            {
                const long long need = -delta;
                if (take_value(*pPeer, need)) applied = -need;
                else if (strict) result = 2; // @note the website refuses the bet
                else
                {
                    /* A debt: what the backpack holds now goes, the rest waits for the next locks */
                    const long long have = lock_value(*pPeer);
                    const long long part = std::min(have, need);
                    if (part > 0 && take_value(*pPeer, part)) applied = -part;
                    if (applied == 0)
                    {
                        /* Nothing to take yet: the same row waits (no new row on every retry) */
                        sql_ok &= mysql_query(db, std::format("UPDATE lock_sync SET applied_at = 0, result = 0 WHERE id = {}", id).c_str()) == 0;
                        stuck = true;
                        continue;
                    }
                    if (need + applied > 0)
                        sql_ok &= mysql_query(db, std::format("INSERT INTO lock_sync (growid, delta, created_at) VALUES ('{}', {}, {})", who, -(need + applied), (long long)now()).c_str()) == 0;
                    stuck = true;
                }
            }
            pPeer->lock_synced += applied;
            net += applied;
            touched |= applied != 0;
            sql_ok &= mysql_query(db, std::format("UPDATE lock_sync SET result = {}, applied = {} WHERE id = {}", result, applied, id).c_str()) == 0;
        }
    }

    pPeer->persist();
    if (!sql_ok || !tx.commit())
    {
        pPeer->slots = before_slots;
        pPeer->lock_synced = before_synced;
        return;
    }
    pPeer->lock_retry_ms = stuck ? ms + 15'000 : 0;
    if (touched)
    {
        ENetEvent event{};
        event.peer = &peer;
        send_inventory_state(event);
        if (net != 0)
            on::ConsoleMessage(&peer, std::format("`oWebsite balance:`` {}{} World Locks ({})", net > 0 ? "`2+" : "`4-", std::llabs(net), wl_text(std::llabs(net))));
    }
}

namespace
{
    /* Every second: players with website changes waiting, and everyone whose backpack locks moved */
    void sync_all_locks(const std::vector<ENetPeer*> &online)
    {
        static std::time_t last = 0;
        const std::time_t moment = now();
        if (moment == last || online.empty()) return;
        last = moment;
        std::unordered_map<std::string, bool> waiting{}; // @note GrowID -> a bet (strict row) is waiting
        if (mysql_query(db, "SELECT LOWER(growid), MAX(strict) FROM lock_sync WHERE applied_at = 0 GROUP BY LOWER(growid) LIMIT 5000") == 0)
        {
            if (MYSQL_RES *res = mysql_store_result(db))
            {
                while (MYSQL_ROW row = mysql_fetch_row(res)) if (row[0]) waiting[row[0]] = row[1] && std::atoi(row[1]) != 0;
                mysql_free_result(res);
            }
        }
        for (ENetPeer *p : online)
        {
            ::peer *pPeer = static_cast<::peer*>(p->data);
            if (!pPeer || pPeer->netid == 0) continue;
            std::string key = pPeer->growid;
            std::ranges::transform(key, key.begin(), [](u_char c) { return (char)std::tolower(c); });
            const auto it = waiting.find(key);
            bridge::sync_locks(*p, it != waiting.end(), it != waiting.end() && it->second);
        }
    }
}

/* --------------- maintenance, announcements, daily logins --------------- */

namespace
{
    bool g_maintenance{false};
    std::string g_maintenance_message{};
    std::string g_gazette{}; // @note server_control.gazette: the latest update notes (the website writes them)
    std::string g_gazette_staff{}; // @note server_control.gazette_staff: the same with the staff-only lines
    long long g_last_announcement{-1};

    std::vector<std::vector<std::string>> rows(const std::string &sql)
    {
        std::vector<std::vector<std::string>> out{};
        if (mysql_query(db, sql.c_str())) return out;
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            const unsigned n = mysql_num_fields(result);
            while (MYSQL_ROW row = mysql_fetch_row(result))
            {
                std::vector<std::string> r(n);
                for (unsigned i = 0; i < n; ++i) r[i] = row[i] ? row[i] : "";
                out.push_back(std::move(r));
            }
            mysql_free_result(result);
        }
        return out;
    }

    void broadcast(const std::string &line, bool overlay)
    {
        peers("", PEER_ALL, [&](ENetPeer &p) {
            const ::peer *other = static_cast<::peer*>(p.data);
            if (!other || other->growid.empty()) return;
            on::ConsoleMessage(&p, line);
            if (overlay) send_varlist(&p, { "OnTextOverlay", line });
        });
    }

    /* The control row written by the site and new announcements (every 10 s). */
    void poll_control(const std::vector<ENetPeer*> &online)
    {
        auto control = rows("SELECT maintenance, maintenance_message, events, IFNULL(gazette, ''), IFNULL(gazette_staff, '') FROM server_control WHERE id = 1");
        if (!control.empty())
        {
            if (control[0].size() > 2) load_event_modes(control[0][2]); // @note /event switches (also set from the website)
            if (control[0].size() > 3) g_gazette = control[0][3];     // @note the website's update notes (src/lib/updates.ts)
            if (control[0].size() > 4) g_gazette_staff = control[0][4]; // @note with the staff-only lines
            check_for_holiday();                                       // @note the client theme follows the events running now
            if (const std::string live = live_events_if_changed(); !live.empty()) // @note which events run, for the website's Events card
                social::exec(std::format("UPDATE server_control SET events_live='{}' WHERE id=1", live));
            const bool maintenance = atoi(control[0][0].c_str()) != 0;
            g_maintenance_message = control[0][1];

            if (maintenance && !g_maintenance)
            {
                /* Maintenance started: announce to everyone, kick non-staff */
                /* Like Growtopia's own server notices: "Global System Message: ..." */
                broadcast(std::format("`4Global System Message``: `o{}``", g_maintenance_message.empty()
                    ? "The server is going down for maintenance. Please come back soon!" : g_maintenance_message), true);
                for (ENetPeer *p : online)
                {
                    ::peer *pPeer = static_cast<::peer*>(p->data);
                    if (pPeer->role >= ::MODERATOR) continue;
                    enet_peer_disconnect_later(p, 0);
                }
            }
            else if (!maintenance && g_maintenance)
                broadcast("`4Global System Message``: `oMaintenance is over. Welcome back!``", false);
            g_maintenance = maintenance;
        }

        const long long moment = (long long)std::time(nullptr);
        if (g_last_announcement < 0)
        {
            auto max = rows("SELECT IFNULL(MAX(id), 0) FROM announcements");
            g_last_announcement = max.empty() ? 0 : atoll(max[0][0].c_str());
            return;
        }
        for (auto &a : rows(std::format("SELECT id, text, author FROM announcements WHERE id > {} AND expires_at > {} ORDER BY id", g_last_announcement, moment)))
        {
            g_last_announcement = std::max(g_last_announcement, atoll(a[0].c_str()));
            broadcast(std::format("`4Global System Message``: `o{}``", a[1]), true);
        }
    }
}

bool bridge::in_maintenance() { return g_maintenance; }
std::string bridge::maintenance_message() { return g_maintenance_message; }

std::string bridge::gazette(bool staff) { return staff && !g_gazette_staff.empty() ? g_gazette_staff : g_gazette; }

std::vector<std::string> bridge::active_announcements()
{
    std::vector<std::string> out{};
    for (auto &a : rows(std::format("SELECT text FROM announcements WHERE expires_at > {} ORDER BY id DESC LIMIT 3", (long long)std::time(nullptr))))
        out.push_back(a[0]);
    return out;
}

bool bridge::queue_item(const ::peer &p, short item_id, int count, const std::string &reason)
{
    if (p.growid.empty() || item_id <= 0 || count <= 0) return false;
    return mysql_query(db, std::format(
        "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at) VALUES ('{}', 0, {}, {}, '{}', {})",
        esc(p.growid), item_id, std::min(count, 200), esc(reason.substr(0, 180)), (long long)now()).c_str()) == 0;
}

bool bridge::record_daily_login(const ::peer &p)
{
    std::time_t t = std::time(nullptr);
    std::tm utc{};
#ifdef _WIN32
    gmtime_s(&utc, &t);
#else
    gmtime_r(&t, &utc);
#endif
    char day[11]{};
    std::strftime(day, sizeof(day), "%Y-%m-%d", &utc);

    const std::string sql = std::format(
        "INSERT IGNORE INTO daily_logins (uid, day, site_user_id, growid, created_at) VALUES ({}, '{}', {}, '{}', {})",
        p.user_id, day, p.site_user_id.empty() ? std::string{"NULL"} : std::format("'{}'", esc(p.site_user_id)), esc(p.growid), (long long)t);
    if (mysql_query(db, sql.c_str())) return false;
    return mysql_affected_rows(db) == 1;
}

namespace
{
    /*
      AUTOSAVE IN ONE TRANSACTION.

      Only the rows that changed since the last autosave are written, all in one
      transaction - one disk flush instead of one per column per row. They are
      marked saved only when the commit succeeded and every statement went
      through; otherwise everything is written again next time.
    */
    template<typename Owner>
    void autosave(std::vector<Owner*> owners, const auto &key_of)
    {
        std::vector<std::pair<Owner*, std::pair<::row_update, std::uint64_t>>> rows;
        for (Owner *o : owners)
            if (auto row = o->autosave_row()) rows.emplace_back(o, std::move(*row));
        if (rows.empty()) return;

        const bool tx = mysql_query(db, "START TRANSACTION") == 0;
        bool all = true;
        for (auto &[owner, row] : rows) all = row.first.execute(key_of(*owner)) && all;
        const bool committed = !tx || mysql_commit(db) == 0;
        if (!committed) { mysql_rollback(db); return; }
        if (!all) return;
        for (auto &[owner, row] : rows) owner->autosaved(row.second);
    }
}

namespace
{
    /*
      WEBSITE DELIVERIES, NEAR-INSTANT.

      A purchase on the site lands in `grant_queue` at once; the game used to
      look only at every 5-second beat, and then with one claim transaction per
      online player - most of them with nothing waiting. Now a single indexed
      query each second (grant_unapplied: applied_at, growid) names the players
      with waiting rows; with nothing pending it returns no rows and costs a
      fraction of a millisecond.

      Delivered ONLY to players who have entered a WORLD: inventory and gem
      packets are ignored while the client is still on the loading screen; the
      delivery would be marked "applied" and never show up on screen. `netid`
      is assigned on world entry, so a waiting row arrives within a second of
      entering a world.
    */
    void deliver_pending(const std::vector<ENetPeer*> &online)
    {
        static std::time_t last = 0;
        const std::time_t moment = now();
        if (moment == last || online.empty()) return;
        last = moment;

        std::unordered_map<std::string, long long> waiting{};
        for (auto &r : rows("SELECT LOWER(growid), MAX(id) FROM grant_queue WHERE applied_at = 0 GROUP BY growid LIMIT 2000"))
            waiting[r[0]] = std::max(waiting[r[0]], std::atoll(r[1].c_str()));
        if (waiting.empty()) return;

        const long long ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
        for (ENetPeer *p : online)
        {
            ::peer *pPeer = static_cast<::peer*>(p->data);
            if (pPeer->netid == 0) continue;
            std::string key = pPeer->growid;
            std::ranges::transform(key, key.begin(), [](u_char c) { return (char)std::tolower(c); });
            const auto it = waiting.find(key);
            if (it == waiting.end()) continue;
            /* Rows that didn't fit wait for room, a newer delivery, or a minute */
            if (pPeer->grant_retry_ms > ms && it->second <= pPeer->grant_retry_id && backpack_print(*pPeer) == pPeer->grant_retry_bag) continue;
            bridge::apply_grants(*p);
        }
    }

    /* Mutes that start or end (staff, the site's panel, the clock) redraw the duct tape within a second */
    void refresh_tapes(const std::vector<ENetPeer*> &online)
    {
        static std::time_t last = 0;
        const std::time_t moment = now();
        if (moment == last) return;
        last = moment;
        for (ENetPeer *p : online) on::RefreshTape(*p);
    }
}

void bridge::tick()
{
    step_timer steps;
    public_chat::tick();
    steps.mark("public chat");
    poll_site_broadcasts();
    poll_site_staff_actions();
    steps.mark("site broadcasts");
    enforce_world_timers(); // @note World Timer (every 5 s)
    steps.mark("world timers");
    security_refresh(); // @note anti-cheat rules and auto-ban policy from the website (every 30 s)
    steps.mark("security rules");
    {
        const std::vector<ENetPeer*> online = logged_in();
        deliver_pending(online); // @note website deliveries (every second, one indexed query)
        steps.mark("website deliveries");
        sync_all_locks(online); // @note one lock wallet: backpack <-> website balance (every second)
        steps.mark("lock wallet");
        refresh_tapes(online);
        steps.mark("duct tape");

        /*
          Player record every 2 seconds: the site reads the backpack, locks,
          gems, clothing (profile picture) and titles from here, and its pages
          refresh themselves every few seconds (LiveRefresh), so a change in the
          game shows on the site almost at once. Only the players who changed
          since the last write are written (the row fingerprint).

          IN SLICES. A sweep over the online players starts every 2 seconds and
          each pass of the game loop writes the next PLAYER_SLICE of them in one
          transaction. Building and writing every row at once held the single
          game thread for 80-100 ms with 1,000 players online (load test
          2026-11-08) - everybody's packets waited, pings jumped.
        */
        static std::vector<ENetPeer*> player_sweep{};
        static std::size_t player_at = 0;
        static std::time_t last_persist = now();
        if (player_at >= player_sweep.size() && now() - last_persist >= 2)
        {
            last_persist = now();
            player_sweep = online;
            player_at = 0;
        }
        if (player_at < player_sweep.size())
        {
            std::vector<::peer*> slice{};
            for (const std::size_t end = std::min(player_sweep.size(), player_at + PLAYER_SLICE); player_at < end; ++player_at)
            {
                ENetPeer *p = player_sweep[player_at];
                const ::peer *pPeer = p->data ? static_cast<::peer*>(p->data) : nullptr;
                if (p->state == ENET_PEER_STATE_CONNECTED && pPeer && pPeer->authenticated && !pPeer->growid.empty()) slice.push_back(static_cast<::peer*>(p->data)); // @note still the same player's connection
            }
            autosave(slice, [](const ::peer &p) -> const std::string& { return p.growid; });
            steps.mark("player autosave");
        }
    }

    /*
      WORLD AUTOSAVE - every 60 seconds, in slices.

      Worlds and players used to be saved only on exit; when the server
      crashed, all building, trading and inventory changes of the last session
      were lost. The bridge runs on the same thread (there is a single MariaDB
      connection), so there is no race. A sweep over the loaded worlds starts
      every minute; each pass writes the next WORLD_SLICE changed worlds (a
      world row carries all 6,000 tiles), never all of them in one go.
    */
    {
        static std::vector<std::string> world_sweep{};
        static std::size_t world_at = 0;
        static std::time_t last_save = now();
        if (world_at >= world_sweep.size() && now() - last_save >= 60)
        {
            last_save = now();
            world_sweep.clear();
            for (const ::world &world : worlds) world_sweep.push_back(world.name);
            world_at = 0;
        }
        if (world_at < world_sweep.size())
        {
            std::vector<::world*> slice{};
            for (const std::size_t end = std::min(world_sweep.size(), world_at + WORLD_SLICE); world_at < end; ++world_at)
                if (auto w = std::ranges::find(worlds, world_sweep[world_at], &::world::name); w != worlds.end()) slice.push_back(&*w); // @note an unloaded world saved itself on the way out
            autosave(slice, [](const ::world &w) -> const std::string& { return w.name; });
            steps.mark("world autosave");
        }
    }
    const std::time_t moment = now();
    if (moment - last_tick < BEAT_INTERVAL) return;
    last_tick = moment;

    const std::vector<ENetPeer*> online = logged_in();

    beat(true, (int)std::ranges::count_if(online, [](ENetPeer *p) { return !static_cast<::peer*>(p->data)->silent; }));
    steps.mark("heartbeat");
    poll_control(online);
    steps.mark("maintenance and announcements");
    market::refresh(); // @note DigiVend price check averages (every minute)
    steps.mark("market prices");
    enforce_moderation(online);
    steps.mark("bans and mutes");
    mark_presence(online);
    steps.mark("presence");
}
