#include "pch.hpp"
#include "https/server_data.hpp"
#include "proton/Variant.hpp"

#include "tools/site_token.hpp"
#include "tools/site_role.hpp"

#include "protocol.hpp"

void action::protocol(ENetEvent& event, const std::string& header)
{
    ::peer *pPeer = static_cast<::peer*>(event.peer->data);
    if (pPeer->authenticated) return;
    pPeer->trusted_login = false;
    pPeer->loaded = false;
    pPeer->growid.clear(); pPeer->password.clear();
    pPeer->site_user_id.clear(); pPeer->site_role.clear();
    pPeer->role = PLAYER;
    try 
    {
        // Mobile clients may put device fields before ltoken; find it by key.
        const ::hPipe fields{header};
        const std::string encoded_token = fields["ltoken"];
        if (!encoded_token.empty())
        {
            /*
              THE SITE'S SIGNED TOKEN is tried FIRST.

              In OldGrowtopia the accounts live on the site; a player who comes through
              the login screen gets a token signed with HMAC-SHA256. If the signature
              holds, the account is PROVEN and no password is asked.

              If it does not hold, it falls back to the C++ server's own format
              (growId=x&password=y) - for local testing and old clients.
            */
            if (const ::site_token token = verify_site_token(encoded_token); token.valid)
            {
                pPeer->growid = token.growid;
                pPeer->site_user_id = token.user_id;
                pPeer->site_role = token.role;
                pPeer->role = site_role_to_game(token.role);
                pPeer->trusted_login = true;
            }
            else
            {
                const std::string decoded = base64_decode(encoded_token);
                if (decoded.empty()) throw std::runtime_error("");

                if (std::size_t pos = decoded.find("growId="); pos != std::string::npos)
                {
                    pos += strlen("growId=");
                    pPeer->growid = decoded.substr(pos, decoded.find('&', pos) - pos);
                }
                if (std::size_t pos = decoded.find("password="); pos != std::string::npos)
                {
                    pos += strlen("password=");
                    pPeer->password = decoded.substr(pos, decoded.find('&', pos) - pos);
                }
            }
        } // @note delete decoded
        if (pPeer->growid.empty()) throw std::runtime_error("");
        if (!pPeer->trusted_login && pPeer->password.empty()) throw std::runtime_error("");
    }
    catch (...) { 
        send_action(*event.peer, "logon_fail", "");
        return; // @note stop processing invalid protocol data
    }

    /* If the password does not match, the login ends here. */
    if (!pPeer->load(pPeer->growid, pPeer->password, pPeer->trusted_login))
    {
        send_action(*event.peer, "logon_fail", "");
        return;
    }

    pPeer->loaded = false; // Redirect snapshots must never overwrite a live player.
    send_varlist(event.peer, {
        "OnSendToServer", 
        (int)gServer_data.port, 
        /*
          Single-use login token.

          The client sends this back in the `token|` field on the second connection;
          that is how we know who is logging in there.
          In the original version it was a constant 0, so there was no verification at
          all in the second stage - whatever was written into the `tankIDName` field,
          that account was opened.
        */
        make_pending_login(pPeer->growid, pPeer->site_user_id, pPeer->site_role), 
        pPeer->user_id, 
        std::format("{}|0|0", gServer_data.server), 
        1, 
        pPeer->growid.c_str()
    }); // @note PACKET_DISCONNECT from client.
}
