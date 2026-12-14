#include "pch.hpp"
#include "tools/social.hpp"
#include "account_security.hpp"

namespace
{
    /* 0 no e-mail, 1 e-mail not verified, 2 verified, 3 verified and two-step login on */
    int email_state(const ::peer &p)
    {
        const auto rows = social::query(std::format("SELECT email_state FROM peer WHERE growid='{}' LIMIT 1", social::esc(p.growid)));
        return rows.empty() || rows[0].empty() ? 0 : std::clamp(std::atoi(rows[0][0].c_str()), 0, 3);
    }

    std::string site()
    {
        const char *host = std::getenv("GAME_CDN_HOST");
        return std::format("https://{}", (host && *host) ? host : "oldgrowtopia.com");
    }
}

void account_security(ENetEvent &event, const std::string &header)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p || !p->authenticated) return;
    const int state = email_state(*p);
    const char *mail = state >= 2 ? "`2Verified``" : state == 1 ? "`6Added, not verified``" : "`4None``";
    const char *two = state == 3 ? "`2On``" : "`4Off``";
    std::string d = std::format(
        "set_default_color|`o\nadd_label_with_icon|big|`wSecure My Account``|left|1424|\nadd_spacer|small|\n"
        "add_textbox|GrowID: `w{}``|left|\n"
        "add_label_with_icon|small|Recovery email: {}|left|{}|\n"
        "add_label_with_icon|small|Two-step login: {}|left|{}|\nadd_spacer|small|\n",
        p->growid, mail, state >= 2 ? 242 : 1432, two, state == 3 ? 242 : 1432);
    if (state >= 2) d += "add_textbox|`2Your account is secured.`` If you forget your password, use \"Forgot your password?\" on the website: a code goes to your email.|left|\n";
    else d += "add_textbox|Add a recovery email on the website and verify it with the code we send. Then you can reset your password if you ever forget it, and turn on two-step login so every sign-in needs an email code.|left|\n";
    d += std::format("add_spacer|small|\nadd_url_button||`wOpen Account Settings``|noflags|{}/panel/settings|Open the OldGrowtopia website?|0|0|\n"
        "end_dialog|account_security|Close||\n", site());
    send_varlist(event.peer, { "OnDialogRequest", d });
}

void send_account_secured(ENetEvent &event)
{
    ::peer *p = static_cast<::peer*>(event.peer->data);
    if (!p) return;
    send_varlist(event.peer, { "SetHasAccountSecured", email_state(*p) >= 2 ? 1u : 0u });
}

int account_email_state(const ::peer &p) { return email_state(p); }
