#include "pch.hpp"
#include <map>
#include "onVariant/ConsoleMessage.hpp"

#include "growscan.hpp"

namespace
{
    constexpr short GROWSCAN = 6016;
    constexpr int PAGE = 50;
    constexpr short SUPER_RARE = 999; // @note rarity 999: items no splice or recipe makes

    struct entry { short id; long long count; };

    std::string lower(std::string s)
    {
        for (char &c : s) c = (char)std::tolower((u_char)c);
        return s;
    }

    /* Blocks: all / fg / bg / untradeable. Floating items: all / clothing / consumable / block / seed / lock / other. */
    bool in_filter(const ::item &it, const std::string &filter, bool floating)
    {
        if (filter.empty() || filter == "all") return true;
        if (!floating)
        {
            if (filter == "fg") return it.type != type::BACKGROUND && it.type != type::SFX_BACKGROUND && it.type != type::ART_WALL;
            if (filter == "bg") return it.type == type::BACKGROUND || it.type == type::SFX_BACKGROUND || it.type == type::ART_WALL;
            if (filter == "untradeable") return it.cat & CAT_UNTRADEABLE;
            return true;
        }
        const bool clothing = it.cloth_type != clothing::NONE, seed = it.type == type::SEED, lock = it.type == type::LOCK;
        const bool consumable = it.type == type::CONSUMEABLE;
        const bool block = !clothing && !seed && !lock && !consumable && it.type != type::GEM && it.hits > 0;
        if (filter == "clothing") return clothing;
        if (filter == "consumable") return consumable;
        if (filter == "seed") return seed;
        if (filter == "lock") return lock;
        if (filter == "block") return block;
        if (filter == "other") return !clothing && !seed && !lock && !consumable && !block;
        return true;
    }

    struct view
    {
        int x{}, y{};
        std::string mode{};   // @note "", "blocks", "items"
        std::string filter{}; // @note see in_filter
        std::string search{};
        int page{};
    };

    void send(ENetEvent &event, ::world &world, const view &v)
    {
        std::string d = std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wThe GrowScan 9000``|left|{}|\n"
            "add_spacer|small|\n", GROWSCAN);
        const std::string embeds = std::format("embed_data|tilex|{}\nembed_data|tiley|{}\nembed_data|mode|{}\nembed_data|filter|{}\nembed_data|page|{}\nembed_data|query|{}\n",
            v.x, v.y, v.mode, v.filter, v.page, v.search);

        if (v.mode.empty())
        {
            d += "add_textbox|What do you want to know about this world?|left|\n"
                 "add_button|scan_blocks|`wWorld Blocks``|noflags|0|0|\n"
                 "add_button|scan_items|`wFloating Items``|noflags|0|0|\n" + embeds +
                 "add_quick_exit|\nend_dialog|growscan|Close||\n";
            send_varlist(event.peer, { "OnDialogRequest", d });
            return;
        }

        const bool floating = v.mode == "items";
        std::map<short, long long> counts{};
        long long total = 0, rarity = 0, super_rare = 0, gems = 0, fg = 0, bg = 0, untradeable = 0;
        if (!floating)
        {
            for (const ::block &b : world.blocks)
                for (int layer = 0; layer < 2; ++layer)
                {
                    const short id = layer == 0 ? b.fg : b.bg;
                    if (id == 0) continue;
                    const ::item &it = id_to_item(id);
                    ++counts[id];
                    ++total;
                    ++(layer == 0 ? fg : bg);
                    if (it.cat & CAT_UNTRADEABLE) ++untradeable;
                    if (it.rarity != SUPER_RARE) rarity += std::max<short>(0, it.rarity);
                    else ++super_rare;
                }
            d += std::format(
                "add_textbox|`wWorld Blocks``|left|\n"
                "add_textbox|This world is made of `w{}`` blocks and `w{}`` backgrounds; `w{}`` of them are untradeable.|left|\n"
                "add_textbox|Super rare items placed: `w{}``|left|\n"
                "add_textbox|Total block rarity: `w{}``|left|\n"
                "add_spacer|small|\n", fg, bg, untradeable, super_rare, rarity);
        }
        else
        {
            for (const ::object &o : world.objects)
            {
                const ::item &it = id_to_item(o.id);
                if (o.id == 112) { gems += o.count; continue; } // @note gems are counted on their own
                counts[(short)o.id] += o.count;
                total += o.count;
                if (it.rarity != SUPER_RARE) rarity += (long long)std::max<short>(0, it.rarity) * o.count;
                else super_rare += o.count;
            }
            d += std::format(
                "add_textbox|`wFloating Items``|left|\n"
                "add_textbox|There are `w{}`` items floating in this world.|left|\n"
                "add_textbox|Total rarity of floating items: `w{}``|left|\n"
                "add_textbox|Super rare items dropped: `w{}``|left|\n"
                "add_textbox|Gems in the world: `w{}``|left|\n"
                "add_spacer|small|\n", total, rarity, super_rare, gems);
        }

        /* The list: filter, search, most first, 50 to a page */
        std::vector<entry> list{};
        const std::string needle = lower(v.search);
        for (const auto &[id, n] : counts)
        {
            const ::item &it = id_to_item(id);
            if (!in_filter(it, v.filter, floating)) continue;
            if (!needle.empty() && lower(it.raw_name).find(needle) == std::string::npos) continue;
            list.push_back({ id, n });
        }
        std::ranges::sort(list, [](const entry &a, const entry &b) { return a.count != b.count ? a.count > b.count : a.id < b.id; });
        const int pages = std::max(1, ((int)list.size() + PAGE - 1) / PAGE);
        const int page = std::clamp(v.page, 0, pages - 1);

        const std::vector<std::pair<const char*, const char*>> tabs = floating
            ? std::vector<std::pair<const char*, const char*>>{ { "all", "All" }, { "clothing", "Clothing" }, { "consumable", "Consumables" }, { "block", "Blocks" }, { "seed", "Seeds" }, { "lock", "Locks" }, { "other", "Other" } }
            : std::vector<std::pair<const char*, const char*>>{ { "all", "All" }, { "fg", "Blocks" }, { "bg", "Backgrounds" }, { "untradeable", "Untradeable" } };
        for (const auto &[key, label] : tabs)
            d += std::format("add_button|filter_{}|{}{}``|noflags|0|0|\n", key, (v.filter.empty() ? std::string{"all"} : v.filter) == key ? "`2> " : "`w", label);
        d += std::format(
            "add_spacer|small|\n"
            "add_text_input|search|Search:|{}|30|\n"
            "add_button|do_search|Search|noflags|0|0|\n"
            "add_spacer|small|\n"
            "add_textbox|`w{}`` kinds - page `w{}``/`w{}``. Pick one to go to it.|left|\n",
            v.search, list.size(), page + 1, pages);
        for (int i = page * PAGE; i < std::min<int>((int)list.size(), (page + 1) * PAGE); ++i)
            d += std::format("add_button_with_icon|goto_{0}|`w{1}``: {2}|staticBlueFrame|{0}|{2}|\n", list[i].id, id_to_item(list[i].id).raw_name, list[i].count);
        d += "add_button_with_icon||END_LIST|noflags|0||\n";
        if (page > 0) d += "add_button|prev_page|`wPrevious Page``|noflags|0|0|\n";
        if (page + 1 < pages) d += "add_button|next_page|`wNext Page``|noflags|0|0|\n";
        view stored = v;
        stored.page = page;
        d += "add_button|back|`wBack``|noflags|0|0|\n" + std::format("embed_data|tilex|{}\nembed_data|tiley|{}\nembed_data|mode|{}\nembed_data|filter|{}\nembed_data|page|{}\nembed_data|query|{}\n",
            stored.x, stored.y, stored.mode, stored.filter, stored.page, stored.search) + "add_quick_exit|\nend_dialog|growscan|Close||\n";
        send_varlist(event.peer, { "OnDialogRequest", d });
    }

    bool may_use(::world &world, const ::peer &p, int x, int y)
    {
        return in_world(x, y) && world.blocks[cord(x, y)].fg == GROWSCAN && tile_access(world, p, x, y);
    }

    /* Picking a listed item: you go to it (the first tile holding the block, or the first such item on the ground) */
    void go_to(ENetEvent &event, ::world &world, const view &v, short id)
    {
        ::peer *p = static_cast<::peer*>(event.peer->data);
        std::optional<::pos> to{};
        if (v.mode == "items")
        {
            if (auto o = std::ranges::find(world.objects, (u_short)id, &::object::id); o != world.objects.end())
                to = ::pos{ std::floor(o->pos.x / 32.0f) * 32.0f, std::floor(o->pos.y / 32.0f) * 32.0f };
        }
        else
            for (int i = 0; i < (int)world.blocks.size(); ++i)
                if (world.blocks[i].fg == id || world.blocks[i].bg == id) { to = ::pos{ (float)(i % 100) * 32.0f, (float)(i / 100) * 32.0f }; break; }
        if (!to) return on::ConsoleMessage(event.peer, std::format("`4There is no `w{}`` here any more.``", id_to_item(id).raw_name));
        p->pos = *to;
        send_varlist(event.peer, { "OnSetPos", CL_Vec2f{ to->x, to->y } }, p->netid);
        on::ConsoleMessage(event.peer, std::format("`oThe GrowScan 9000 takes you to the `w{}``.``", id_to_item(id).raw_name));
    }
}

void show_growscan(ENetEvent &event, ::world &world, const ::pos &at)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!may_use(world, *p, (int)at.x, (int)at.y))
        return on::ConsoleMessage(event.peer, "`4Only those with access to this GrowScan 9000 can use it.``");
    send(event, world, view{ (int)at.x, (int)at.y });
}

void growscan_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    auto world = std::ranges::find(worlds, p->recent_worlds.back(), &::world::name);
    if (world == worlds.end()) return;
    const std::string clicked = hPipe["buttonClicked"];
    /* `query` is the search the page was made with; the text box only counts when Search is pressed */
    view v{ atoi(hPipe["tilex"].c_str()), atoi(hPipe["tiley"].c_str()), hPipe["mode"], hPipe["filter"], hPipe[clicked == "do_search" ? "search" : "query"], atoi(hPipe["page"].c_str()) };
    if (v.mode != "blocks" && v.mode != "items") v.mode.clear();
    if (!may_use(*world, *p, v.x, v.y)) return;
    std::erase_if(v.search, [](char c) { return c == '|' || c == '\n' || c == '\r' || c == '`'; });
    if (v.search.size() > 30) v.search.resize(30);

    if (clicked == "scan_blocks" || clicked == "scan_items") v = view{ v.x, v.y, clicked == "scan_blocks" ? "blocks" : "items" };
    else if (clicked == "back") v = view{ v.x, v.y };
    else if (clicked.starts_with("filter_")) { v.filter = clicked.substr(7); v.page = 0; }
    else if (clicked == "do_search") v.page = 0;
    else if (clicked == "next_page") ++v.page;
    else if (clicked == "prev_page") --v.page;
    else if (clicked.starts_with("goto_")) return go_to(event, *world, v, (short)atoi(clicked.substr(5).c_str()));
    else return; // @note Close
    send(event, *world, v);
}
