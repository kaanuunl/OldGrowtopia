#include "pch.hpp"
#include <chrono>
#include "dimension.hpp"

namespace
{
    constexpr short DIMENSION_BLOCK = 6156;
    /*
      Measured off a recording of the real game (the wiki's "Dimension Block placed in a world", 2020-09-20):
      the blocks show for ~530 ms - the client turns them as they phase in - then stay invisible ~4.97 s;
      the loop is ~5.5 s ("slightly flickering every five seconds").
    */
    constexpr long long PERIOD_MS = 5500, SHOWN_MS = 530;
    constexpr int MAX_TILES = 400;                         // @note a world full of them: the first 400 flicker
    bool shown = false;

    long long now_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
}

void dimension_tick()
{
    const bool want = (now_ms() % PERIOD_MS) < SHOWN_MS;
    if (want == shown) return;
    shown = want;
    for (::world &w : worlds)
    {
        if (w.blocks.size() != 6000) continue;
        ENetPeer *any = nullptr;
        peers(w.name, PEER_SAME_WORLD, [&](ENetPeer &p) { if (!any) any = &p; });
        if (!any) continue;
        ENetEvent event{ .peer = any };
        int n = 0;
        for (int i = 0; i < 6000 && n < MAX_TILES; ++i)
        {
            ::block &b = w.blocks[i];
            if (b.fg != DIMENSION_BLOCK) continue;
            ++n;
            const bool on = (b.state[2] & S_TOGGLE) != 0;
            if (on == want) continue;
            if (want) b.state[2] |= S_TOGGLE; else b.state[2] &= ~S_TOGGLE;
            send_tile_update(event, ::gamePacket{ .id = b.fg, .punch = ::pos{ (float)(i % 100), (float)(i / 100) } }, b, w);
        }
    }
}
