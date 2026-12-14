#pragma once
#include <string>
#include <string_view>
#include <algorithm>

namespace security_network
{
    // This is an unverified client claim, never a device identity or ban key.
    inline std::string normalize_mac(std::string_view value)
    {
        if (value.size() != 17) return {};
        std::string out{value};
        for (std::size_t i = 0; i < out.size(); ++i)
        {
            if (i % 3 == 2) { if (out[i] != ':' && out[i] != '-') return {}; out[i] = ':'; }
            else if (out[i] >= 'A' && out[i] <= 'F') out[i] += 'a' - 'A';
            else if (!((out[i] >= '0' && out[i] <= '9') || (out[i] >= 'a' && out[i] <= 'f'))) return {};
        }
        // Common unavailable-device values are not useful network evidence.
        if (out == "00:00:00:00:00:00" || out == "ff:ff:ff:ff:ff:ff" || out == "02:00:00:00:00:00") return {};
        return out;
    }

    inline std::string login_mac(std::string_view packet)
    {
        std::string result;
        bool seen = false;
        while (!packet.empty())
        {
            const auto end = packet.find('\n');
            auto line = packet.substr(0, end);
            if (!line.empty() && line.back() == '\r') line.remove_suffix(1);
            if (line.starts_with("mac|"))
            {
                if (seen) return {}; // Conflicting duplicate fields are omitted.
                seen = true;
                result = normalize_mac(line.substr(4));
            }
            if (end == std::string_view::npos) break;
            packet.remove_prefix(end + 1);
        }
        return result;
    }

    inline std::string detail(std::string_view text, std::string_view observed_ip, std::string_view client_mac)
    {
        std::string suffix;
        // observed_ip is supplied by ENet, never read from a client packet.
        if (!observed_ip.empty() && observed_ip.size() <= 45 && std::all_of(observed_ip.begin(), observed_ip.end(), [](char c) {
            return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') || c == ':' || c == '.';
        }))
        {
            suffix = " [network ip=" + std::string{observed_ip};
            if (const auto mac = normalize_mac(client_mac); !mac.empty()) suffix += " client_mac=" + mac;
            suffix += "]";
        }
        const std::size_t limit = 768 - suffix.size();
        std::size_t end = std::min(text.size(), limit);
        // Do not cut through a UTF-8 code point.
        if (end < text.size()) while (end > 0 && (static_cast<unsigned char>(text[end]) & 0xc0) == 0x80) --end;
        std::string safe{text.substr(0, end)};
        for (char &c : safe)
        {
            if (static_cast<unsigned char>(c) < 0x20 || c == 0x7f) c = ' ';
            else if (c == '[') c = '(';
            else if (c == ']') c = ')';
        }
        return safe + suffix;
    }
}
