#include "pch.hpp"
#include "onVariant/ConsoleMessage.hpp"

#include "rift.hpp"

/*
  RIFT CAPE (10424) and RIFT WINGS (11478): "Create two unique looks and use a
  rift in time and space to change between them. Wrench yourself to customise."

  The client draws them from OnRiftCape / OnRiftWings (netID = the wearer):
  u32 flags, u32 colour x4, u32 cycle seconds. Layout read from the client's
  handlers (Mac 4.19); each feature has one bit per style (style 1 = low bit):

    Cape   bit 0/1 collar, 2/3 closed cape, 4/5 open on movement, 6/7 aura,
           bits 8-9 / 10-11 aura type (1 = 1st, 2 = 2nd, 3 = 3rd), bit 12 time dilation;
           colours: cape 1, cape 2, collar 1, collar 2
    Wings  bit 0/1 open wings, 2/3 closed wings, 4/5 trail, 6/7 stamp particle,
           bits 8-9 / 10-11 trail type, 12-13 / 14-15 material, bit 16 time dilation;
           colours: wings 1, wings 2, metal 1, metal 2

  Both styles are on one page, the style's controls end in 0 (Style 1) or 1
  (Style 2). The client turns these checkboxes into radio groups by name:
  `dialog_rift_cape` checkbox_aura_{1st,2nd,3rd}<0|1>, `dialog_rift_wings`
  checkbox_open_wings / checkbox_closed_wings, checkbox_trail_{1st,2nd,3rd}
  and checkbox_material_{1st,2nd,3rd} (each + 0|1). It looks every one of
  them up when the window opens and crashes (the player is dropped) if one is
  missing - the window used to show one style per page with unsuffixed names.
*/

namespace
{
    constexpr int CAPE_TIME = 12, WINGS_TIME = 16; // @note the Time Dilation bit
    constexpr u_int MAX_CYCLE = 86400;

    bool bit(u_int flags, int n) { return (flags >> n) & 1u; }
    void set_bit(u_int &flags, int n, bool on) { flags = on ? (flags | (1u << n)) : (flags & ~(1u << n)); }
    int two_bits(u_int flags, int n) { return (int)((flags >> n) & 3u); }
    void set_two_bits(u_int &flags, int n, int value) { flags = (flags & ~(3u << n)) | ((u_int)(value & 3) << n); }

    std::string rgb_text(u_int c) { return std::format("{},{},{}", (c >> 8) & 0xff, (c >> 16) & 0xff, (c >> 24) & 0xff); }

    /* "R,G,B" -> colour; anything else keeps the old one */
    u_int parse_rgb(const std::string &text, u_int old)
    {
        int v[3]{};
        std::size_t start = 0;
        for (int i = 0; i < 3; ++i)
        {
            const std::size_t comma = i < 2 ? text.find(',', start) : text.size();
            if (comma == std::string::npos) return old;
            const std::string part = text.substr(start, comma - start);
            if (part.empty() || part.size() > 3 || !std::ranges::all_of(part, [](char c) { return std::isdigit((u_char)c); })) return old;
            v[i] = std::min(255, atoi(part.c_str()));
            start = comma + 1;
        }
        return rift_rgb((u_int)v[0], (u_int)v[1], (u_int)v[2]);
    }

    /* The checked one of a style's 1st/2nd/3rd radio group (0 = none) */
    int picked(const ::hPipe &hPipe, const std::string &prefix, int style)
    {
        for (int i = 0; const char *n : { "1st", "2nd", "3rd" })
        {
            ++i;
            if (hPipe[std::format("{}_{}{}", prefix, n, style)] == "1") return i;
        }
        return 0;
    }

    /* A 1st/2nd/3rd radio group of one style (`value` 1-3; none checked counts as the 1st) */
    std::string radio(const std::string &prefix, int style, int value, const std::array<const char*, 3> &labels)
    {
        std::string out{};
        for (int i = 0; const char *n : { "1st", "2nd", "3rd" })
        {
            out += std::format("add_checkbox|{}_{}{}|{}|{}\n", prefix, n, style, labels[i], (value == 0 ? 1 : value) == i + 1 ? 1 : 0);
            ++i;
        }
        return out;
    }

    bool wearing(const ::peer &p, short id) { return std::ranges::any_of(p.clothing, [id](float c) { return (short)c == id; }); }

    std::string header(short item, const char *name, const ::rift_look &look, int time_bit)
    {
        return std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`w{1}``|left|{0}|\n"
            "add_spacer|small|\n"
            "add_textbox|Create two unique looks and use a rift in time and space to change between them!|left|\n"
            "add_spacer|small|\n"
            "add_checkbox|checkbox_time_dilation|Time Dilation On / Off|{2}\n"
            "add_text_input|cycle_time|Time Dilation Cycle Time:|{3}|5|\n"
            "add_smalltext|Seconds between the two looks (1-86400).|left|\n",
            item, name, bit(look.flags, time_bit) ? 1 : 0, look.cycle);
    }

    void apply_common(const ::hPipe &hPipe, ::rift_look &look, int time_bit)
    {
        set_bit(look.flags, time_bit, hPipe["checkbox_time_dilation"] == "1");
        const std::string cycle = hPipe["cycle_time"];
        if (!cycle.empty() && cycle.size() <= 5 && std::ranges::all_of(cycle, [](char c) { return std::isdigit((u_char)c); }))
            look.cycle = std::clamp<u_int>((u_int)atoi(cycle.c_str()), 1u, MAX_CYCLE);
    }

    void broadcast(ENetPeer &peer)
    {
        const ::peer *p = static_cast<::peer*>(peer.data);
        if (p->netid == 0 || p->recent_worlds.back().empty()) return send_rift(peer, *p);
        peers(p->recent_worlds.back(), PEER_SAME_WORLD, [&](ENetPeer &target) {
            const ::peer *viewer = static_cast<::peer*>(target.data);
            if (viewer && !hidden_from(*p, *viewer)) send_rift(target, *p);
        });
    }

    /* After the answer: the defaults (the window again) or done */
    void finish(ENetEvent &event, const ::hPipe &hPipe, bool wings)
    {
        ::peer *pPeer = static_cast<::peer*>(event.peer->data);
        pPeer->rift_set = true;
        const bool restore = hPipe["buttonClicked"] == "restore_default";
        if (restore) (wings ? pPeer->rift_wings : pPeer->rift_cape) = wings ? RIFT_WINGS_DEFAULT : RIFT_CAPE_DEFAULT;
        broadcast(*event.peer);
        if (restore) return show_rift(event, wings);
        on::ConsoleMessage(event.peer, std::format("`2Your {} is updated.``", wings ? "Rift Wings" : "Rift Cape"));
    }
}

void send_rift(ENetPeer &target, const ::peer &p)
{
    if (p.netid == 0) return;
    if (wearing(p, RIFT_CAPE))
    {
        const ::rift_look &c = p.rift_cape;
        send_varlist(&target, { "OnRiftCape", c.flags, c.colors[0], c.colors[1], c.colors[2], c.colors[3], c.cycle }, p.netid);
    }
    if (wearing(p, RIFT_WINGS))
    {
        const ::rift_look &w = p.rift_wings;
        send_varlist(&target, { "OnRiftWings", w.flags, w.colors[0], w.colors[1], w.colors[2], w.colors[3], w.cycle }, p.netid);
    }
}

void show_rift(ENetEvent &event, bool wings)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!wearing(*pPeer, wings ? RIFT_WINGS : RIFT_CAPE))
        return on::ConsoleMessage(event.peer, std::format("Put on your `w{}`` first.", wings ? "Rift Wings" : "Rift Cape"));

    std::string d{};
    if (!wings)
    {
        const ::rift_look &c = pPeer->rift_cape;
        d = header(RIFT_CAPE, "Rift Cape", c, CAPE_TIME);
        for (int s = 0; s < 2; ++s)
            d += std::format(
                "add_spacer|small|\n"
                "add_label|big|`wCape Style {0}``|left|\n"
                "add_spacer|small|\n"
                "add_text_input|cape_color{1}|Cape Color (R,G,B):|{2}|11|\n"
                "add_checkbox|checkbox_cape_collar{1}|Cape Collar On / Off|{3}\n"
                "add_text_input|collar_color{1}|Collar Color (R,G,B):|{4}|11|\n"
                "add_checkbox|checkbox_closed_cape{1}|Closed Cape|{5}\n"
                "add_checkbox|checkbox_open_on_move{1}|Open Cape on Movement|{6}\n"
                "add_checkbox|checkbox_aura{1}|Aura On / Off|{7}\n"
                "{8}",
                s + 1, s, rgb_text(c.colors[s]), bit(c.flags, 0 + s) ? 1 : 0, rgb_text(c.colors[2 + s]),
                bit(c.flags, 2 + s) ? 1 : 0, bit(c.flags, 4 + s) ? 1 : 0, bit(c.flags, 6 + s) ? 1 : 0,
                radio("checkbox_aura", s, two_bits(c.flags, 8 + 2 * s), { "Portal Aura", "Starfield Aura", "Electrical Aura" }));
    }
    else
    {
        const ::rift_look &w = pPeer->rift_wings;
        d = header(RIFT_WINGS, "Rift Wings", w, WINGS_TIME);
        for (int s = 0; s < 2; ++s)
        {
            const bool open = bit(w.flags, 0 + s) || !bit(w.flags, 2 + s);
            d += std::format(
                "add_spacer|small|\n"
                "add_label|big|`wWings Style {0}``|left|\n"
                "add_spacer|small|\n"
                "add_text_input|wings_color{1}|Wings Color (R,G,B):|{2}|11|\n"
                "add_text_input|metal_color{1}|Metal Color (R,G,B):|{3}|11|\n"
                "add_checkbox|checkbox_open_wings{1}|Open Wings|{4}\n"
                "add_checkbox|checkbox_closed_wings{1}|Closed Wings|{5}\n"
                "add_checkbox|checkbox_trail{1}|Trail On / Off|{6}\n"
                "{7}"
                "add_checkbox|checkbox_stamp{1}|Stamp Particle|{8}\n"
                "add_textbox|Material:|left|\n"
                "{9}",
                s + 1, s, rgb_text(w.colors[s]), rgb_text(w.colors[2 + s]), open ? 1 : 0, open ? 0 : 1,
                bit(w.flags, 4 + s) ? 1 : 0,
                radio("checkbox_trail", s, two_bits(w.flags, 8 + 2 * s), { "1st Trail", "2nd Trail", "3rd Trail" }),
                bit(w.flags, 6 + s) ? 1 : 0,
                radio("checkbox_material", s, two_bits(w.flags, 12 + 2 * s), { "Feathers", "Scales", "Bionic Blades" }));
        }
    }
    d += std::format(
        "add_spacer|small|\n"
        "add_button|restore_default|Restore to Default|noflags|0|0|\n"
        "add_quick_exit|\n"
        "end_dialog|{}|Cancel|Update|\n", wings ? "dialog_rift_wings" : "dialog_rift_cape");
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void rift_cape_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!wearing(*pPeer, RIFT_CAPE) || hPipe["buttonClicked"] == "Cancel") return;
    ::rift_look &c = pPeer->rift_cape;

    apply_common(hPipe, c, CAPE_TIME);
    for (int s = 0; s < 2; ++s)
    {
        const std::string n = std::to_string(s);
        c.colors[s] = parse_rgb(hPipe["cape_color" + n], c.colors[s]);
        c.colors[2 + s] = parse_rgb(hPipe["collar_color" + n], c.colors[2 + s]);
        set_bit(c.flags, 0 + s, hPipe["checkbox_cape_collar" + n] == "1");
        set_bit(c.flags, 2 + s, hPipe["checkbox_closed_cape" + n] == "1");
        set_bit(c.flags, 4 + s, hPipe["checkbox_open_on_move" + n] == "1");
        set_bit(c.flags, 6 + s, hPipe["checkbox_aura" + n] == "1");
        const int aura = picked(hPipe, "checkbox_aura", s);
        set_two_bits(c.flags, 8 + 2 * s, aura != 0 ? aura : std::max(1, two_bits(c.flags, 8 + 2 * s)));
    }
    finish(event, hPipe, false);
}

void rift_wings_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (!wearing(*pPeer, RIFT_WINGS) || hPipe["buttonClicked"] == "Cancel") return;
    ::rift_look &w = pPeer->rift_wings;

    apply_common(hPipe, w, WINGS_TIME);
    for (int s = 0; s < 2; ++s)
    {
        const std::string n = std::to_string(s);
        w.colors[s] = parse_rgb(hPipe["wings_color" + n], w.colors[s]);
        w.colors[2 + s] = parse_rgb(hPipe["metal_color" + n], w.colors[2 + s]);
        /* Open or closed: one of the two (the client shows them as a pair) */
        const bool open = hPipe["checkbox_open_wings" + n] == "1" || hPipe["checkbox_closed_wings" + n] != "1";
        set_bit(w.flags, 0 + s, open);
        set_bit(w.flags, 2 + s, !open);
        set_bit(w.flags, 4 + s, hPipe["checkbox_trail" + n] == "1");
        set_bit(w.flags, 6 + s, hPipe["checkbox_stamp" + n] == "1");
        const int trail = picked(hPipe, "checkbox_trail", s);
        set_two_bits(w.flags, 8 + 2 * s, trail != 0 ? trail : std::max(1, two_bits(w.flags, 8 + 2 * s)));
        const int material = picked(hPipe, "checkbox_material", s);
        set_two_bits(w.flags, 12 + 2 * s, material != 0 ? material : std::max(1, two_bits(w.flags, 12 + 2 * s)));
    }
    finish(event, hPipe, true);
}
