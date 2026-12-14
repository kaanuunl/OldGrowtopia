#pragma once

/*
  REDEEM CODE - the store's "Redeem Code" button (OPENDIALOG&showredeemcodewindow:
  the client sends action|showredeemcodewindow and closes the store).

  A window asks for the code; a code in the redeem_codes table (filled by the
  server's owner: code, item, count, uses_left (-1 no limit), expires_at (unix,
  0 never)) gives its item once per account. Five tries a minute.
*/

/** action|showredeemcodewindow */
extern void redeem_code_window(ENetEvent &event, const std::string &header);

/** The window (dialog "redeem_code"). */
extern void redeem_code_return(ENetEvent &event, const ::hPipe &hPipe);
