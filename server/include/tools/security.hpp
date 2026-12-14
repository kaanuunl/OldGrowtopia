#pragma once

/* Informational / critical event for the staff pages (site: /panel/admin/security, /panel/admin/audit). */
extern void security_record(ENetPeer &peer, const std::string &kind, const std::string &detail, bool critical = false);

/*
  A detector found something (tools/anticheat.cpp). The website rule for
  `kind` (security_rules: enforce / review / off) decides how it is recorded;
  only proven tampering under an `enforce` rule counts toward the automatic
  ban (security_control). Staff are never banned automatically.
*/
extern void security_violation(ENetPeer &peer, const std::string &kind, const std::string &detail, bool proven_tampering = false);

/* Critical alert about this session (for example a refused duplication); online staff see it in game. */
extern void security_alert(ENetPeer &peer, const std::string &kind, const std::string &detail);

/*
  Growtopia's ban presentation: "Warning from System" to the player, the
  "The Ancient Ones have banned ..." announcement, an effect where the player
  stood, then the disconnect. Used by automatic and staff bans.
*/
extern void security_present_ban(ENetPeer &target, long long until, const std::string &reason);

/* Ban length as Growtopia writes it: "2 days", "5 hours", "730 days" (permanent). */
extern std::string security_ban_span(long long until);

/* Reload rule modes and the auto-ban policy written by the website (every 30 s; force = now). */
extern void security_refresh(bool force = false);

extern void poll_site_broadcasts();
extern void poll_site_staff_actions();
