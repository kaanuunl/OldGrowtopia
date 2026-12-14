#include "pch.hpp"
#include "tools/market_price.hpp"
#include "tools/anticheat.hpp"
#include <chrono>
#include <unordered_map>

#include "tools/site_role.hpp"
#include "tools/security.hpp"
#include "tools/social.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "onVariant/SetClothing.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_count
#include "action/dialog_return/world_settings.hpp"
#include "world_moderation.hpp"             // @note find_in_world

#include "trade.hpp"

/*
  TRADING.

  The "Trade" button in the wrench menu and the client's trade packets used to
  be connected to nothing: the window did not open. The flow and the packet
  format were worked out from the Growtopia client's code (trade.hpp).

  Against copying: the offer is kept only in memory; at the moment of the swap
  (after both sides say "Do The Trade!") ownership and backpack room are
  checked again and the items change hands in a SINGLE step, and both players
  are saved immediately. When the offer changes, both sides' acceptance is
  reset; if the offer the accepting player saw (the client appends it to the end
  of the packet) is not the same as the one on the server, it does not count as
  accepted.
*/

namespace
{
    constexpr std::size_t TRADE_SLOTS = 4;
    constexpr long long ACCEPT_LOCK_MS = 1500; // @note the client locks the accept button for 2 s

    long long now_ms()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now().time_since_epoch()).count();
    }

    ::world *world_of(const ::peer &p)
    {
        if (p.netid == 0) return nullptr;
        auto it = std::ranges::find(worlds, p.recent_worlds.back(), &::world::name);
        return it != worlds.end() ? &*it : nullptr;
    }

    /* Trade partner: in the same world and mutual. */
    ENetPeer *partner_of(const ::peer &p)
    {
        if (!p.trade_with) return nullptr;
        for (ENetPeer &e : std::span(host->peers, host->peerCount))
        {
            if (e.state != ENET_PEER_STATE_CONNECTED || !e.data) continue;
            const ::peer *o = static_cast<::peer*>(e.data);
            if (o->user_id == p.trade_with && o->trade_with == p.user_id &&
                o->netid != 0 && o->recent_worlds.back() == p.recent_worlds.back()) return &e;
        }
        return nullptr;
    }

    void reset_state(::peer &p)
    {
        p.trade_with = 0;
        p.trade_started = p.trade_locked = false;
        p.trade_offer.clear();
        p.trade_accepted = p.trade_confirming = p.trade_confirmed = false;
        p.trade_changed_ms = 0;
    }

    void overlay(ENetPeer *p, const std::string &text)
    {
        if (p) send_varlist(p, { "OnTextOverlay", text });
    }

    void bubble(ENetPeer *p, const std::string &text)
    {
        if (p && p->data) send_varlist(p, { "OnTalkBubble", static_cast<::peer*>(p->data)->netid, text, 0u, 1u });
    }

    bool tradeable(short id)
    {
        const ::item &it = id_to_item(id);
        if (id <= 0 || it.id == 0) return false;
        if ((it.cat & CAT_UNTRADEABLE) && id != 1424) return false; // @note the World Key moves only by trade
        if (it.type == type::FIST || it.type == type::WRENCH) return false;
        return id != MAGPLANT_REMOTE_ID; // @note the remote is tied to the world
    }

    std::string status_data(const ::peer &p, bool reset)
    {
        std::string out{};
        for (const ::slot &s : p.trade_offer) out += std::format("add_slot|{}|{}\n", s.id, s.count);
        out += std::format("locked|{}\n", p.trade_locked ? 1 : 0);
        if (reset) out += "reset_locks|1\n";
        out += std::format("accepted|{}\n", p.trade_accepted ? 1 : 0);
        return out;
    }

    /* The offer of player `about`, sent to client `to` */
    void send_status(ENetPeer &to, const ::peer &about, bool reset)
    {
        const bool self = static_cast<::peer*>(to.data)->user_id == about.user_id;
        send_varlist(&to, { "OnTradeStatus", about.netid, std::string{},
                            self ? std::string{} : std::format("`o{}``'s offer.``", about.growid),
                            status_data(about, reset) });
    }

    /* The state of both sides, sent to both clients */
    void sync(ENetPeer &a, ENetPeer &b, bool reset)
    {
        const ::peer *pa = static_cast<::peer*>(a.data);
        const ::peer *pb = static_cast<::peer*>(b.data);
        send_status(a, *pa, reset); send_status(a, *pb, reset);
        send_status(b, *pb, reset); send_status(b, *pa, reset);
    }

    std::string offer_text(const std::vector<::slot> &offer)
    {
        if (offer.empty()) return "nothing";
        std::string out{};
        for (const ::slot &s : offer)
            out += std::format("{}{} {}", out.empty() ? "" : ", ", s.count, id_to_item(s.id).raw_name);
        return out;
    }

    /* Is everything in the offer still in the backpack */
    bool owns_offer(const ::peer &p)
    {
        return std::ranges::all_of(p.trade_offer, [&](const ::slot &s) { return inventory_count(p, s.id) >= s.count; });
    }

    /* Whether the backpack of `receiver` can hold `gets` after giving their own offer; if not, why */
    std::string room_problem(const ::peer &receiver, const std::vector<::slot> &gets)
    {
        std::unordered_map<short, int> counts{};
        for (const ::slot &s : receiver.slots) if (s.count > 0) counts[s.id] += s.count;
        for (const ::slot &g : receiver.trade_offer)
            if ((counts[g.id] -= g.count) <= 0) counts.erase(g.id);
        for (const ::slot &r : gets)
            if ((counts[r.id] += r.count) > 200)
                return std::format("`4Oops - {} is carrying too many {} and can't fit that many in their backpack.``",
                                   receiver.growid, id_to_item(r.id).raw_name);
        if ((int)counts.size() > receiver.slot_size)
            return std::format("`w{}`` needs more backpack room first!", receiver.growid);
        return {};
    }

    /* Whether the counter-offer the accepting player saw ("item|<item>|<count>") is the same as the one on the server */
    bool seen_matches(const std::string &header, const std::vector<::slot> &offer)
    {
        const std::vector<std::string> t = readch(header, '|');
        std::vector<std::pair<int, int>> seen{};
        for (std::size_t i = 0; i + 2 < t.size(); ++i)
            if (t[i] == "item") seen.emplace_back(atoi(t[i + 1].c_str()), atoi(t[i + 2].c_str()));
        if (seen.size() != offer.size()) return false;
        auto same = [&](bool swapped) {
            return std::ranges::all_of(offer, [&](const ::slot &s) {
                return std::ranges::count(seen, swapped ? std::pair<int, int>{s.count, s.id} : std::pair<int, int>{s.id, s.count}) >= 1;
            });
        };
        return same(false);
    }

    /*
      The partner while the trade is open, or nullptr while our request waits
      for an answer. Growtopia opens the requester's window at once and lets
      them fill their side in the meantime; the server used to ignore every
      item they picked until the other player answered.
      @return false if the trade is gone (it is cancelled)
    */
    bool offer_partner(ENetEvent &event, ENetPeer *&partner)
    {
        ::peer *me = static_cast<::peer*>(event.peer->data);
        if (me->trade_with == 0 || me->trade_confirming || me->trade_locked) return false;
        partner = partner_of(*me);
        if (!partner && me->trade_started) { cancel_trade(*event.peer, ""); return false; }
        return true;
    }

    /* Set the count for `id` in the offer (0 = remove); the acceptance of both sides is reset */
    void set_offer(ENetEvent &event, ENetPeer *partner, short id, int count)
    {
        ::peer *me = static_cast<::peer*>(event.peer->data);
        auto it = std::ranges::find(me->trade_offer, id, &::slot::id);
        if (count <= 0)
        {
            if (it == me->trade_offer.end()) return;
            me->trade_offer.erase(it);
        }
        else if (it != me->trade_offer.end()) it->count = (short)count;
        else
        {
            if (me->trade_offer.size() >= TRADE_SLOTS) return overlay(event.peer, "You can only trade 4 different items at a time!");
            me->trade_offer.emplace_back(id, (short)count);
        }
        me->trade_accepted = me->trade_locked = false;
        me->trade_changed_ms = now_ms();
        if (!partner) return send_status(*event.peer, *me, true); // @note still waiting for the other player
        ::peer *other = static_cast<::peer*>(partner->data);
        other->trade_accepted = other->trade_locked = false;
        sync(*event.peer, *partner, true);
        overlay(partner, "The deal has changed");
    }

    std::string confirm_rows(const std::vector<::slot> &offer, bool getting)
    {
        if (offer.empty()) return std::format("add_textbox|{}Nothing!``|left|\n", getting ? "`2" : "`4");
        std::string out{};
        for (const ::slot &s : offer)
            out += std::format("add_label_with_icon|small|(`w{}``) `w{}``|left|{}|\n", s.count, id_to_item(s.id).raw_name, s.id);
        return out;
    }

    void send_confirmation(ENetPeer &to, const ::peer &me, const ::peer &other)
    {
        send_varlist(&to, { "OnDialogRequest",
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wTrade Confirmation``|left|1366|\n"
            "add_spacer|small|\n"
            "add_textbox|`4You'll give:``|left|\n" + confirm_rows(me.trade_offer, false) +
            "add_spacer|small|\n"
            "add_textbox|`2You'll get:``|left|\n" + confirm_rows(other.trade_offer, true) +
            "add_spacer|small|\n"
            "add_button|dothetrade|`oDo The Trade!``|noflags|0|0|\n"
            "end_dialog|trade_confirm||Cancel|\n" });
    }

    /* Both sides accepted: final checks, then the confirmation window */
    void begin_confirmation(ENetPeer &a, ENetPeer &b)
    {
        ::peer *pa = static_cast<::peer*>(a.data);
        ::peer *pb = static_cast<::peer*>(b.data);

        if (!owns_offer(*pa) || !owns_offer(*pb))
        {
            const std::string who = !owns_offer(*pa) ? pa->growid : pb->growid;
            cancel_trade(a, std::format("`4Trade canceled:`` {} doesn't have the offered items anymore.", who));
            overlay(&a, std::format("`4Trade canceled:`` {} doesn't have the offered items anymore.", who));
            return;
        }
        std::string problem = room_problem(*pa, pb->trade_offer);
        if (problem.empty()) problem = room_problem(*pb, pa->trade_offer);
        if (!problem.empty())
        {
            overlay(&a, problem); overlay(&b, problem);
            pa->trade_accepted = pb->trade_accepted = false;
            sync(a, b, true);
            return;
        }

        pa->trade_confirming = pb->trade_confirming = true;
        pa->trade_confirmed = pb->trade_confirmed = false;
        send_varlist(&a, { "OnForceTradeEnd" });
        send_varlist(&b, { "OnForceTradeEnd" });
        send_confirmation(a, *pa, *pb);
        send_confirmation(b, *pb, *pa);
    }

    /* The swap: in a single step, everything is checked again first */
    void execute(ENetPeer &a, ENetPeer &b)
    {
        ::peer *pa = static_cast<::peer*>(a.data);
        ::peer *pb = static_cast<::peer*>(b.data);
        ::world *world = world_of(*pa);
        if (!world || world_of(*pb) != world) return cancel_trade(a, "");

        std::string problem{};
        if (!owns_offer(*pa) || !owns_offer(*pb))
            problem = std::format("`4Trade canceled:`` {} doesn't have the offered items anymore.", !owns_offer(*pa) ? pa->growid : pb->growid);
        if (problem.empty()) problem = room_problem(*pa, pb->trade_offer);
        if (problem.empty()) problem = room_problem(*pb, pa->trade_offer);
        if (!problem.empty())
        {
            cancel_trade(a, problem);
            overlay(&a, problem);
            return;
        }

        const std::vector<::slot> from_a = pa->trade_offer, from_b = pb->trade_offer;
        ENetEvent ea{ .peer = &a }, eb{ .peer = &b };
        const auto a_slots = pa->slots, b_slots = pb->slots;
        const auto a_clothing = pa->clothing, b_clothing = pb->clothing;
        bool saved = false;
        {
            db_transaction transaction;
            if (transaction)
            {
                for (const ::slot &s : from_a) pa->emplace({s.id, (short)-s.count});
                for (const ::slot &s : from_b) pb->emplace({s.id, (short)-s.count});
                for (const ::slot &s : from_a) pb->emplace(s);
                for (const ::slot &s : from_b) pa->emplace(s);

                /* Duplication guard: both backpacks together hold exactly what they held before. */
                anticheat::totals was{}, now{};
                anticheat::add_slots(was, a_slots);   anticheat::add_slots(was, b_slots);
                anticheat::add_slots(now, pa->slots); anticheat::add_slots(now, pb->slots);
                if (anticheat::conserved(a, "trade", was, now))
                {
                    pa->persist(); pb->persist();
                    saved = transaction.commit();
                }
            }
        }
        if (!saved)
        {
            pa->slots = a_slots; pb->slots = b_slots;
            pa->clothing = a_clothing; pb->clothing = b_clothing;
            cancel_trade(a, "The trade could not be saved. Your items have been kept.");
            overlay(&a, "The trade could not be saved. Your items have been kept.");
            return;
        }
        send_inventory_state(ea); send_inventory_state(eb);
        pa->update_effects(); pb->update_effects();
        on::SetClothing(a); on::SetClothing(b);

        /* The items fly from one player to the other (ITEM_EFFECT, type 3) */
        int delay = 500;
        auto fly = [&](const std::vector<::slot> &offer, const ::peer &from, const ::peer &to) {
            for (const ::slot &s : offer)
            {
                state_visuals(a, ::gamePacket{ .type = 0x13 | (3 << 24), .netid = to.netid, .uid = from.netid,
                                               .id = delay, .punch = ::pos{ (int)s.id, (int)s.id } });
                delay += 500;
            }
        };
        fly(from_a, *pa, *pb);
        fly(from_b, *pb, *pa);

        /* World Key (Growtopia): handing it over in your own world hands over the world */
        auto has_key = [](const std::vector<::slot> &offer) { return std::ranges::any_of(offer, [](const ::slot &s) { return s.id == 1424; }); };
        if (has_key(from_a)) world_key_traded(*world, a, b);
        if (has_key(from_b)) world_key_traded(*world, b, a);
        market::record_trade(from_a, from_b); // @note locks for one kind of item: a price for the DigiVend check

        security_record(a, "TRADE_COMPLETE", std::format("partner={}; world={}; gave=[{}]; received=[{}]", pb->growid, world->name, offer_text(from_a), offer_text(from_b)), true);
        security_record(b, "TRADE_COMPLETE", std::format("partner={}; world={}; gave=[{}]; received=[{}]", pa->growid, world->name, offer_text(from_b), offer_text(from_a)), true);
        /* Social Portal > Trade History (dialog_return/socialportal.cpp) */
        {
            const long long at = (long long)std::time(nullptr);
            auto row = [&](const ::peer &me, const ::peer &other, const std::vector<::slot> &gave, const std::vector<::slot> &got) {
                return std::format("({},'{}','{}','{}','{}',{})", me.user_id, social::esc(other.growid), social::esc(world->name),
                    social::esc(offer_text(gave).substr(0, 700)), social::esc(offer_text(got).substr(0, 700)), at);
            };
            social::exec("INSERT INTO trade_log(uid,partner,world,gave,received,traded_at) VALUES" + row(*pa, *pb, from_a, from_b) + "," + row(*pb, *pa, from_b, from_a));
        }

        const std::string first = std::format("`1{} traded {} to {}.``", pa->growid, offer_text(from_a), pb->growid);
        const std::string second = std::format("`1{} traded {} to {}.``", pb->growid, offer_text(from_b), pa->growid);
        peers(world->name, PEER_SAME_WORLD, [&](ENetPeer &p) {
            on::ConsoleMessage(&p, first);
            on::ConsoleMessage(&p, second);
            send_varlist(&p, { "OnPlayPositioned", "audio/keypad_hit.wav" }, pa->netid, delay);
        });
        std::printf("[trade] %s -> %s: %s | %s -> %s: %s\n", pa->growid.c_str(), pb->growid.c_str(), offer_text(from_a).c_str(),
                    pb->growid.c_str(), pa->growid.c_str(), offer_text(from_b).c_str());

        reset_state(*pa);
        reset_state(*pb);

    }
}

void cancel_trade(ENetPeer &peer, const std::string &text)
{
    ::peer *me = static_cast<::peer*>(peer.data);
    if (!me || me->trade_with == 0) return;

    for (ENetPeer &e : std::span(host->peers, host->peerCount))
    {
        if (e.state != ENET_PEER_STATE_CONNECTED || !e.data || &e == &peer) continue;
        ::peer *o = static_cast<::peer*>(e.data);
        if (o->user_id != me->trade_with || o->trade_with != me->user_id) continue;
        const bool open = o->trade_started || o->trade_confirming;
        send_varlist(&e, { "OnForceTradeEnd" });
        if (open && !text.empty()) overlay(&e, text);
        reset_state(*o);
    }
    if (peer.state == ENET_PEER_STATE_CONNECTED) send_varlist(&peer, { "OnForceTradeEnd" });
    reset_state(*me);
}

void start_trade(ENetEvent &event, ENetPeer &target)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ::peer *other = static_cast<::peer*>(target.data);
    ::world *world = world_of(*me);
    if (!world || !other || other->netid == 0 || other->recent_worlds.back() != world->name) return;

    if (other->user_id == me->user_id)
        return bubble(event.peer, "You trade all your stuff to yourself in exchange for all your stuff.");
    /* A trade shows both names: not while either side is invisible */
    if (me->silent) return overlay(event.peer, "You can't trade while invisible. Type `$/invis`` to show yourself first.");
    if (hidden_from(*other, *me)) return;
    if (me->trade_confirming) return;
    if (other->trade_with != 0 && other->trade_with != me->user_id && (other->trade_started || other->trade_confirming))
        return overlay(event.peer, "That player is busy trading with someone else.");
    if (me->trade_with == other->user_id && me->trade_started) return; // @note already open
    if (me->trade_with != 0) cancel_trade(*event.peer); // @note previous request/trade

    reset_state(*me);
    me->trade_with = other->user_id;
    send_varlist(event.peer, { "OnStartTrade", other->display_growid, other->netid });

    /* The other side had also requested us: the trade starts, with what they already put in */
    if (other->trade_with == me->user_id && !other->trade_started)
    {
        me->trade_started = other->trade_started = true;
        std::erase_if(other->trade_offer, [&](const ::slot &s) { return inventory_count(*other, s.id) < s.count; });
        other->trade_accepted = other->trade_locked = false;
        sync(*event.peer, target, true);
        return;
    }
    on::ConsoleMessage(&target, std::format(
        "`#TRADE ALERT:`` `w{0}`` wants to trade with you!  To start, use the `wWrench`` on that person's wrench icon, or type `w/trade {0}``",
        me->growid));
    send_varlist(&target, { "OnPlayPositioned", "audio/cash_register.wav" }, other->netid);
}

void cmd_trade(ENetEvent& event, const std::string_view text)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ::world *world = world_of(*me);
    if (!world) return;
    /* "trade Name" -> "Name" */
    const std::size_t space = text.find(' ');
    std::string_view rest = (space == std::string_view::npos) ? std::string_view{} : text.substr(space + 1);
    while (!rest.empty() && rest.front() == ' ') rest.remove_prefix(1);
    const std::string_view name = rest.substr(0, rest.find(' '));
    if (name.empty()) return on::ConsoleMessage(event.peer, "Usage: `$/trade <player>``");
    ENetPeer *target = find_in_world(*world, name, me);
    if (!target) return on::ConsoleMessage(event.peer, std::format("`4Oops:`` there's nobody called `w{}`` in this world.", name));
    start_trade(event, *target);
}

void action::trade_started(ENetEvent& event, const std::string& header)
{
    /* The client reports that it opened the window; the state already exists on the server */
}

void action::trade_cancel(ENetEvent& event, const std::string& header)
{
    cancel_trade(*event.peer);
}

void action::mod_trade(ENetEvent& event, const std::string& header)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ::hPipe hPipe{ header };
    const short id = (short)atoi(hPipe["itemID"].c_str());
    ENetPeer *partner = nullptr;
    if (!offer_partner(event, partner)) return;

    const int have = inventory_count(*me, id);
    if (have <= 0) return anticheat::not_owned(*event.peer, id, "trade offer");
    if (!tradeable(id)) return overlay(event.peer, "You'd be sorry if you lost that!");
    const bool listed = std::ranges::find(me->trade_offer, id, &::slot::id) != me->trade_offer.end();
    if (!listed && me->trade_offer.size() >= TRADE_SLOTS) return overlay(event.peer, "You can only trade 4 different items at a time!");

    if (have == 1) return set_offer(event, partner, id, 1);

    const ::item &item = id_to_item(id);
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\n"
        "add_label_with_icon|big|`2Trade`` `w{}``|left|{}|\n"
        "add_textbox|`2Trade how many?`` (you have {})|left|\n"
        "add_text_input|count||{}|5|\n"
        "embed_data|itemID|{}\n"
        "end_dialog|trade_item|Cancel|OK|\n",
        item.raw_name, id, have, have, id) });
}

void action::rem_trade(ENetEvent& event, const std::string& header)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ::hPipe hPipe{ header };
    const short id = (short)atoi(hPipe["itemID"].c_str());
    ENetPeer *partner = nullptr;
    if (!offer_partner(event, partner)) return;
    set_offer(event, partner, id, 0);
}

void trade_item_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ENetPeer *partner = nullptr;
    if (!offer_partner(event, partner)) return;

    const short id = (short)atoi(hPipe["itemID"].c_str());
    const std::string raw = hPipe["count"];
    const int count = atoi(raw.c_str());
    if (count < 0 || raw.starts_with('-'))
        return overlay(event.peer, "Whatever scammer. Bet you liked the game more before this cool trade system!");
    if (!tradeable(id)) return overlay(event.peer, "You'd be sorry if you lost that!");
    const int have = inventory_count(*me, id);
    if (have <= 0) return anticheat::not_owned(*event.peer, id, "trade offer");
    set_offer(event, partner, id, std::min(count, have));
}

void action::trade_lock(ENetEvent& event, const std::string& header)
{
    auto *me = static_cast<::peer*>(event.peer->data);
    if (!me->trade_started || me->trade_confirming) return;
    auto *partner = partner_of(*me);
    if (!partner) return cancel_trade(*event.peer);
    auto *other = static_cast<::peer*>(partner->data);
    const ::hPipe fields{header};
    me->trade_locked = fields["status"] == "1";
    me->trade_accepted = other->trade_accepted = false;
    sync(*event.peer, *partner, false);
}

void action::trade_accept(ENetEvent& event, const std::string& header)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    ::hPipe hPipe{ header };
    const bool want = hPipe["status"] == "1";
    if (!me->trade_started || me->trade_confirming) return;
    ENetPeer *partner = partner_of(*me);
    if (!partner) return cancel_trade(*event.peer, "");
    ::peer *other = static_cast<::peer*>(partner->data);

    if (want)
    {
        /* If the offer changed a moment ago, or the offer the player saw is stale, it does not count as accepted */
        if (now_ms() - other->trade_changed_ms < ACCEPT_LOCK_MS || !seen_matches(header, other->trade_offer))
        {
            me->trade_accepted = false;
            sync(*event.peer, *partner, true);
            return overlay(event.peer, "The deal has changed");
        }
    }
    me->trade_accepted = want;
    send_status(*partner, *me, false);
    send_status(*event.peer, *me, false);
    if (me->trade_accepted && other->trade_accepted) begin_confirmation(*event.peer, *partner);
}

void trade_confirm_return(ENetEvent& event, const ::hPipe &hPipe)
{
    ::peer *me = static_cast<::peer*>(event.peer->data);
    if (!me->trade_confirming) return;
    ENetPeer *partner = partner_of(*me);
    if (!partner) return cancel_trade(*event.peer, "");
    ::peer *other = static_cast<::peer*>(partner->data);

    if (hPipe["buttonClicked"] != "dothetrade")
    {
        cancel_trade(*event.peer, "Trade was not accepted by the other player, cancelling.");
        return;
    }
    me->trade_confirmed = true;
    if (!other->trade_confirmed)
    {
        bubble(partner, std::format("`o[`w{}`o accepted the trade, waiting for you]``", me->growid));
        bubble(event.peer, std::format("`o[Waiting for `w{}`o...]``", other->growid));
        return;
    }
    execute(*event.peer, *partner);
}
