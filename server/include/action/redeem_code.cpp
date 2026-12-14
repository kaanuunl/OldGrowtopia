#include "pch.hpp"
#include <unordered_map>
#include "tools/social.hpp"
#include "tools/security.hpp"
#include "onVariant/ConsoleMessage.hpp"
#include "action/dialog_return/vending.hpp" // @note inventory_room()

#include "redeem_code.hpp"

namespace
{
    constexpr int TRIES_PER_MINUTE = 5; // @note codes can't be guessed by trying many
    std::unordered_map<int, std::pair<long long, int>> tries{}; // @note uid -> (minute, tries)

    void window(ENetEvent &event, const std::string &note)
    {
        send_varlist(event.peer, { "OnDialogRequest", std::format(
            "set_default_color|`o\n"
            "add_label_with_icon|big|`wRedeem Code``|left|10858|\n"
            "add_spacer|small|\n"
            "{}"
            "add_textbox|Enter a code to redeem its reward.|left|\n"
            "add_text_input|code|Code:||32|\n"
            "add_spacer|small|\n"
            "add_quick_exit|\n"
            "end_dialog|redeem_code|Cancel|Redeem|\n",
            note.empty() ? std::string{} : std::format("add_textbox|{}|left|\nadd_spacer|small|\n", note)) });
    }

    std::string clean_code(const std::string &raw)
    {
        std::string out{};
        for (char c : raw)
            if (std::isalnum((u_char)c) || c == '-') out += (char)std::toupper((u_char)c);
        return out.substr(0, 32);
    }
}

void redeem_code_window(ENetEvent &event, const std::string &)
{
    window(event, "");
}

void redeem_code_return(ENetEvent &event, const ::hPipe &hPipe)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || p->user_id == 0) return;
    const std::string code = clean_code(hPipe["code"]);
    if (code.empty()) return window(event, "`4Enter a code.``");

    const long long now = (long long)std::time(nullptr);
    auto &[minute, count] = tries[p->user_id];
    if (minute != now / 60) { minute = now / 60; count = 0; }
    if (++count > TRIES_PER_MINUTE) return window(event, "`4Too many tries - wait a minute and try again.``");

    const auto rows = social::query(std::format("SELECT item, count, uses_left, expires_at FROM redeem_codes WHERE code = '{}'", social::esc(code)));
    if (rows.empty() || rows[0].size() < 4) return window(event, "`4That code is invalid.``");
    const short item = (short)std::atoi(rows[0][0].c_str());
    const int amount = std::clamp(std::atoi(rows[0][1].c_str()), 1, 200);
    const int uses_left = std::atoi(rows[0][2].c_str());
    const long long expires = std::atoll(rows[0][3].c_str());
    if ((expires > 0 && expires <= now) || uses_left == 0 || item <= 0) return window(event, "`4That code has expired.``");
    if (!social::query(std::format("SELECT 1 FROM redeem_code_uses WHERE code = '{}' AND uid = {}", social::esc(code), p->user_id)).empty())
        return window(event, "`4You already redeemed that code.``");

    const bool new_slot = std::ranges::find(p->slots, item, &::slot::id) == p->slots.end();
    if (inventory_room(*p, item) < amount || (new_slot && (int)p->slots.size() >= p->slot_size))
        return backpack_full(event, item, "Make room, then redeem the code again.");

    /* Used once per account; a code with uses_left > 0 runs out (-1 = no limit) */
    if (!social::exec(std::format("INSERT INTO redeem_code_uses (code, uid, used_at) VALUES ('{}', {}, {})", social::esc(code), p->user_id, now)))
        return window(event, "`4You already redeemed that code.``");
    if (uses_left > 0) social::exec(std::format("UPDATE redeem_codes SET uses_left = uses_left - 1 WHERE code = '{}' AND uses_left > 0", social::esc(code)));

    modify_item_inventory(event, ::slot(item, (short)amount));
    p->persist();
    security_record(*event.peer, "REDEEM_CODE", std::format("code={} item={} count={}", code, item, amount), false);
    send_varlist(event.peer, { "OnDialogRequest", std::format(
        "set_default_color|`o\nadd_label_with_icon|big|`wCode Redeemed!``|left|{}|\nadd_spacer|small|\n"
        "add_textbox|You got `w{}`` `w{}``!|left|\nadd_quick_exit|\nend_dialog|redeem_done|OK||\n", item, amount, id_to_item(item).raw_name) });
}
