#pragma once
#include "enet/enet.h"
#include <string>
#include <algorithm>
#ifdef _WIN32
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#endif

namespace security_network
{
    // This ENet fork formats get_host_ip() as an endpoint including the port.
    // Format only the peer's network address bytes; never parse a client field.
    inline std::string observed_ip(const ENetAddress &address)
    {
        char text[INET6_ADDRSTRLEN]{};
        const void *bytes = nullptr;
        int family = AF_INET;
        if (address.type == ENET_ADDRESS_TYPE_IPV4) bytes = address.host.v4;
        else if (address.type == ENET_ADDRESS_TYPE_IPV6)
        {
            const auto *v6 = reinterpret_cast<const unsigned char *>(address.host.v6);
            if (std::all_of(v6, v6 + 10, [](auto b) { return b == 0; }) && v6[10] == 0xff && v6[11] == 0xff)
                bytes = v6 + 12;
            else { bytes = v6; family = AF_INET6; }
        }
        else return {};
        return inet_ntop(family, bytes, text, sizeof(text)) ? std::string{text} : std::string{};
    }
}
