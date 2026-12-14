#pragma once

/*
  SECURE MY ACCOUNT (Growtopia: the pause menu's "Secure My Account"
  button, action|AccountSecurity). The account lives on the website: its
  recovery e-mail, whether it is verified and whether two-step login is on
  are mirrored into peer.email_state by the site (src/lib/wl-bank.ts), every
  few seconds. The window shows them and opens the website's settings,
  where the e-mail is added and verified; with a verified e-mail
  "Forgot your password?" can reset the password.
*/

/** The pause menu's Secure My Account (action|AccountSecurity). */
extern void account_security(ENetEvent &event, const std::string &header);

/** At login: SetHasAccountSecured (a verified recovery e-mail). */
extern void send_account_secured(ENetEvent &event);

/** The recovery e-mail's state the website mirrors (peer.email_state): 0 none, 1 not verified, 2 verified, 3 verified with two-step login. */
extern int account_email_state(const ::peer &p);
