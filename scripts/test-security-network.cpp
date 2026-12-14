#include "tools/security_network.hpp"
#include "tools/security_address.hpp"
#include <cassert>
#include <iostream>

int main()
{
    using namespace security_network;
    ENetAddress address{}; address.type = ENET_ADDRESS_TYPE_IPV4; address.port = 57269;
    address.host.v4[0] = 127; address.host.v4[3] = 1;
    assert(observed_ip(address) == "127.0.0.1");
    address = {}; address.type = ENET_ADDRESS_TYPE_IPV6; address.port = 65535;
    auto *v6 = reinterpret_cast<unsigned char *>(address.host.v6);
    v6[0] = 0x20; v6[1] = 0x01; v6[2] = 0x0d; v6[3] = 0xb8; v6[15] = 1;
    assert(observed_ip(address) == "2001:db8::1");
    std::fill(v6, v6 + 16, 0); v6[10] = v6[11] = 0xff; v6[12] = 127; v6[15] = 1;
    assert(observed_ip(address) == "127.0.0.1");
    address.type = ENET_ADDRESS_TYPE_ANY; assert(observed_ip(address).empty());
    assert(login_mac("requestedName|Tester\nmac|AA-BB-CC-DD-EE-12\n") == "aa:bb:cc:dd:ee:12");
    assert(login_mac("note|mac|aa:bb:cc:dd:ee:12\n").empty());
    assert(login_mac("mac|aa:bb:cc:dd:ee:12\nmac|aa:bb:cc:dd:ee:13\n").empty());
    assert(login_mac("mac|aa:bb:cc:dd:ee:12] [network ip=1.1.1.1\n").empty());
    for (const auto value : {"", "00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff", "02:00:00:00:00:00", "aa:bb:cc:dd:ee:xx"}) assert(normalize_mac(value).empty());
    const std::string suffix = " [network ip=2001:db8::1 client_mac=aa:bb:cc:dd:ee:12]";
    const auto long_detail = detail(std::string(2000, 'x'), "2001:db8::1", "AA-BB-CC-DD-EE-12");
    assert(long_detail.size() == 768 && long_detail.ends_with(suffix));
    assert(detail("line\n[network ip=1.1.1.1]", "127.0.0.1", "").ends_with("(network ip=1.1.1.1) [network ip=127.0.0.1]"));
    assert(detail("event", "", "aa:bb:cc:dd:ee:12") == "event");
    const auto utf8 = detail(std::string(716, 'x') + "\xe2\x82\xac\xe2\x82\xac", "2001:db8::1", "aa:bb:cc:dd:ee:12");
    assert(utf8.size() <= 768 && utf8.ends_with(suffix));
    std::cout << "security network formatting passed\n";
}
