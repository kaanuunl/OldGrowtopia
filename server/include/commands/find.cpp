#include "pch.hpp"
#include "find.hpp"

/*
  /find - the staff item finder.

  `/find` alone opens the client's own list (add_searchable_item_list), which
  filters as you type but leaves out every item with the "hidden" item flag -
  about 450 of them: Bedrock, the Main (World) Door, the Heroman Cape, Data
  Bedrock, the Starship hull...

  `/find words` (or Search in the window) searches every item on the server,
  hidden ones too:
    - case, apostrophes and dashes don't matter ("ash blade" finds Ash's Blade,
      "no face" finds No-Face) and the words may come in any order;
    - the best matches come first: the exact name, then names starting with
      the words, then words starting with them, then anywhere in the name;
      an item comes before its seed;
    - a number finds that item id, and the usual shorthand works (wl, dl, bgl, ghc...).
  A pick goes through find_item/find_amount; after the item is given the first
  window opens again (like a new /find), so the next item can be picked.
*/

namespace
{
    constexpr std::size_t MAX_RESULTS = 60ull;

    /* lowercase letters and digits; anything else separates words ("Ash's" -> "ashs", "No-Face" -> "no face") */
    std::string normalize(std::string_view s)
    {
        std::string out{};
        for (char c : s)
        {
            const u_char u = (u_char)c;
            if (std::isalnum(u)) out += (char)std::tolower(u);
            else if (c == '\'' || c == '`') continue; // @note "Ash's" stays one word
            else if (!out.empty() && out.back() != ' ') out += ' ';
        }
        while (!out.empty() && out.back() == ' ') out.pop_back();
        return out;
    }

    std::vector<std::string> words_of(const std::string &s)
    {
        std::vector<std::string> out{};
        for (std::size_t at = 0; at < s.size(); )
        {
            const std::size_t end = std::min(s.find(' ', at), s.size());
            if (end > at) out.emplace_back(s.substr(at, end - at));
            at = end + 1;
        }
        return out;
    }

    /* 0 = exact, 1 = starts with the query, 2 = every word starts a word of the name, 3 = every word somewhere; -1 = no match */
    int match_tier(const std::string &name, const std::string &query, const std::vector<std::string> &words)
    {
        if (name == query) return 0;
        if (name.starts_with(query)) return 1;
        bool word_starts = true;
        for (const std::string &w : words)
        {
            const std::size_t at = name.find(w);
            if (at == std::string::npos) return -1;
            bool starts = false;
            for (std::size_t p = at; p != std::string::npos; p = name.find(w, p + 1))
                if (p == 0 || name[p - 1] == ' ') { starts = true; break; }
            word_starts = word_starts && starts;
        }
        return word_starts ? 2 : 3;
    }

    /* Growtopia shorthand: "/find wl" means the World Lock, not every name with "wl" in it */
    std::string expand_shorthand(const std::string &query)
    {
        static const std::unordered_map<std::string, std::string> SHORT{
            { "wl", "world lock" }, { "dl", "diamond lock" }, { "bgl", "blue gem lock" }, { "sl", "small lock" },
            { "bl", "big lock" }, { "hl", "huge lock" }, { "ghc", "golden heart crystal" }, { "gbc", "golden booty chest" },
            { "sgbc", "super golden booty chest" }, { "gt", "growtoken" }, { "mgt", "mega growtoken" },
        };
        const auto it = SHORT.find(query);
        return it != SHORT.end() ? it->second : query;
    }

    std::string clean_query(std::string_view text)
    {
        std::string want{ text };
        std::erase_if(want, [](char c) { return c == '|' || c == '\n' || c == '\r' || c == '`'; });
        while (!want.empty() && want.front() == ' ') want.erase(want.begin());
        while (!want.empty() && want.back() == ' ') want.pop_back();
        if (want.size() > 40) want.resize(40);
        return want;
    }
}

void show_find_home(ENetEvent& event)
{
    /* The first window: the client's own searchable list (it filters as the box is typed in) */
    send_varlist(event.peer, {
        "OnDialogRequest",
        "set_default_color|`o\n"
        "add_text_input|n|Search: ||26|\n"
        "add_searchable_item_list||sourceType:allItems;listType:iconWithCustomLabel;resultLimit:30|n|\n"
        "add_spacer|small|\n"
        /* The client's list leaves these out by a fixed id list (fn 0x100b219af), whatever items.dat says: they get buttons here */
        "add_textbox|`wSpecial blocks`` (never in the list above):|left|\n"
        "add_button_with_icon|searchableItemListButton_6_|Main Door|staticBlueFrame|6||\n"
        "add_button_with_icon|searchableItemListButton_8_|Bedrock|staticBlueFrame|8||\n"
        "add_button_with_icon|searchableItemListButton_3760_|Data Bedrock|staticBlueFrame|3760||\n"
        "add_button_with_icon||END_LIST|noflags|0||\n"
        "add_spacer|small|\n"
        "add_smalltext|Not in the list? Type part of its name and press `wSearch`` - every item shows up there.|left|\n"
        "add_quick_exit|\n"
        "end_dialog|find_item|Close|Search|"
    });
}

void show_find(ENetEvent& event, std::string_view text)
{
    const std::string want = clean_query(text);
    const std::string query = expand_shorthand(normalize(want));

    if (query.empty()) return show_find_home(event);

    struct hit { int tier; bool seed; std::size_t length; u_short id; };
    std::vector<hit> hits{};
    const std::vector<std::string> words = words_of(query);
    const bool number = std::ranges::all_of(want, [](char c) { return std::isdigit((u_char)c); });
    for (const ::item &it : items)
    {
        if (it.id == 0 || it.raw_name.starts_with("null_item")) continue;
        int tier = match_tier(normalize(it.raw_name), query, words);
        if (number && std::to_string(it.id) == want) tier = 0;
        if (tier < 0) continue;
        hits.push_back({ tier, it.type == type::SEED, it.raw_name.size(), it.id });
    }
    std::ranges::sort(hits, [](const hit &a, const hit &b) {
        return std::tie(a.tier, a.seed, a.length, a.id) < std::tie(b.tier, b.seed, b.length, b.id);
    });

    std::string found{};
    for (std::size_t i = 0; i < hits.size() && i < MAX_RESULTS; ++i)
        found += std::format("add_button_with_icon|searchableItemListButton_{0}_|{1}|staticBlueFrame|{0}||\n", hits[i].id, id_to_item(hits[i].id).raw_name);
    if (!found.empty()) found += "add_button_with_icon||END_LIST|noflags|0||\n";

    const std::string summary =
        hits.empty() ? std::format("`4No item names match \"{}\".`` Try fewer or shorter words.", want) :
        hits.size() > MAX_RESULTS ? std::format("`w{}`` items match \"{}\" - the best {} are shown. Add a word to narrow it down.", hits.size(), want, MAX_RESULTS) :
        std::format("`w{}`` item{} match{} \"{}\":", hits.size(), hits.size() == 1 ? "" : "s", hits.size() == 1 ? "es" : "", want);

    send_varlist(event.peer, {
        "OnDialogRequest",
        std::format(
            "set_default_color|`o\n"
            "add_text_input|n|Search: |{}|26|\n"
            "add_smalltext|{}|left|\n"
            "add_spacer|small|\n"
            "{}"
            "add_spacer|small|\n"
            "embed_data|search|{}\n"
            "add_quick_exit|\n"
            "end_dialog|find_item|Close|Search|",
            want, summary, found, want)
    });
}

void find(ENetEvent& event, const std::string_view text)
{
    show_find(event, text.size() > 5 ? text.substr(5) : std::string_view{}); // @note "find " + name
}
