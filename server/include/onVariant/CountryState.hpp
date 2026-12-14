#pragma once

namespace on
{
    /** Country + title flags (Growtopia `OnCountryState`) - to everyone in the world. */
    extern void CountryState(ENetEvent& event);

    /** Sends the country/title state of `subject` to `target` only. */
    extern void CountryStateTo(ENetPeer &target, const ::peer &subject);
}

/** Country state text such as "tr|showGuild|maxLevel|doctor". */
extern std::string country_state(const ::peer &p);

/** Only the flag (interface/flags/<flag>.rttex): "rt" for staff, "g4g", or the login's country, "us" when it isn't a plain code. */
extern std::string country_flag(const ::peer &p);
