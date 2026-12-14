#include "pch.hpp"
#include <bit>
#include <cstring>

#include "profile.hpp"

/*
  Layout (little endian), version 1:
    u32 'PRF1'
    u8 online_status | u32 hide | u16 n + notebook bytes
    5 x 10 x i16 wardrobe
    u16 n + n x u32 ignored
    u16 n + n bytes seeds
    u8 n + n x i64 stats
    32 bytes achieved
    u8 legend_quest | u8 legend_step | i64 legend_progress
    i64 played | u8 wrench_style | u8 legend_title | u32 missions
    u32 event_day | u16 blarney_kissed | u16 wolf_done
    u32 carnival_wins | u32 booth_credit | u8 ring_step | u8 ring_task | i16 ring_item | i64 ring_goal | i64 ring_progress
    u32 eye_color | u8 eye_drops | u8 growlactus | u32 lens_layers | u8 lens_count
    i16 wrench_icon | i16 wrench_fg
  A short or unknown record decodes as far as it goes; the rest keeps its default.
*/
namespace
{
    constexpr u_int MAGIC = 0x31465250; // @note "PRF1"

    struct writer
    {
        std::vector<u_char> out{};
        template<typename T> void put(T v) { u_char b[sizeof(T)]; std::memcpy(b, &v, sizeof(T)); out.insert(out.end(), b, b + sizeof(T)); }
        void bytes(const void *p, std::size_t n) { const u_char *c = static_cast<const u_char*>(p); out.insert(out.end(), c, c + n); }
    };

    struct reader
    {
        const std::vector<u_char> &in;
        std::size_t at{};
        bool ok{true};
        template<typename T> T get()
        {
            T v{};
            if (!ok || at + sizeof(T) > in.size()) { ok = false; return v; }
            std::memcpy(&v, in.data() + at, sizeof(T));
            at += sizeof(T);
            return v;
        }
        bool bytes(void *p, std::size_t n)
        {
            if (!ok || at + n > in.size()) { ok = false; return false; }
            std::memcpy(p, in.data() + at, n);
            at += n;
            return true;
        }
    };
}

std::vector<u_char> player_profile::encode() const
{
    writer w{};
    w.put<u_int>(MAGIC);
    w.put<u_char>(online_status);
    w.put<u_int>(hide);
    const std::size_t nb = std::min(notebook.size(), NOTEBOOK_MAX);
    w.put<u_short>((u_short)nb);
    w.bytes(notebook.data(), nb);
    for (const auto &outfit : wardrobe) for (short id : outfit) w.put<short>(id);
    const std::size_t ni = std::min<std::size_t>(ignored.size(), 500);
    w.put<u_short>((u_short)ni);
    for (std::size_t i = 0; i < ni; ++i) w.put<int>(ignored[i]);
    const std::size_t ns = std::min<std::size_t>(seeds.size(), 4096);
    w.put<u_short>((u_short)ns);
    w.bytes(seeds.data(), ns);
    w.put<u_char>((u_char)stats.size());
    for (long long v : stats) w.put<long long>(v);
    w.bytes(achieved.data(), achieved.size());
    w.put<u_char>(legend_quest);
    w.put<u_char>(legend_step);
    w.put<long long>(legend_progress);
    w.put<long long>(played);
    w.put<u_char>(wrench_style);
    w.put<u_char>(legend_title ? 1 : 0);
    w.put<u_int>(missions);
    w.put<u_int>(event_day);
    w.put<u_short>(blarney_kissed);
    w.put<u_short>(wolf_done);
    w.put<u_int>(carnival_wins);
    w.put<u_int>(booth_credit);
    w.put<u_char>(ring_step);
    w.put<u_char>(ring_task);
    w.put<short>(ring_item);
    w.put<long long>(ring_goal);
    w.put<long long>(ring_progress);
    w.put<u_int>(eye_color);
    w.put<u_char>(eye_drops);
    w.put<u_char>(growlactus);
    w.put<u_int>(lens_layers);
    w.put<u_char>(lens_count);
    w.put<short>(wrench_icon);
    w.put<short>(wrench_fg);
    return w.out;
}

void player_profile::decode(const std::vector<u_char> &data)
{
    *this = player_profile{};
    reader r{ data };
    if (r.get<u_int>() != MAGIC) return;
    online_status = std::min<u_char>(r.get<u_char>(), 2);
    hide = r.get<u_int>();
    const u_short nb = r.get<u_short>();
    if (nb <= NOTEBOOK_MAX) { notebook.resize(nb); if (!r.bytes(notebook.data(), nb)) notebook.clear(); }
    for (auto &outfit : wardrobe) for (short &id : outfit) id = r.get<short>();
    const u_short ni = r.get<u_short>();
    for (u_short i = 0; i < ni && r.ok && i < 500; ++i) ignored.push_back(r.get<int>());
    const u_short ns = r.get<u_short>();
    if (ns <= 4096) { seeds.resize(ns); if (!r.bytes(seeds.data(), ns)) seeds.clear(); }
    const u_char nstats = r.get<u_char>();
    for (u_char i = 0; i < nstats && r.ok; ++i)
    {
        const long long v = r.get<long long>();
        if (i < stats.size()) stats[i] = std::max(0ll, v);
    }
    r.bytes(achieved.data(), achieved.size());
    legend_quest = r.get<u_char>();
    legend_step = r.get<u_char>();
    legend_progress = std::max(0ll, r.get<long long>());
    played = std::max(0ll, r.get<long long>());
    wrench_style = r.get<u_char>();
    legend_title = r.get<u_char>() == 1;
    missions = r.get<u_int>();
    event_day = r.get<u_int>();
    blarney_kissed = r.get<u_short>();
    wolf_done = r.get<u_short>() & 0x1ff;
    carnival_wins = r.get<u_int>();
    booth_credit = r.get<u_int>() % 100;
    ring_step = std::min<u_char>(r.get<u_char>(), 10);
    ring_task = r.get<u_char>();
    ring_item = r.get<short>();
    ring_goal = std::max(0ll, r.get<long long>());
    ring_progress = std::max(0ll, r.get<long long>());
    eye_color = r.get<u_int>();
    eye_drops = std::min<u_char>(r.get<u_char>(), 8);
    growlactus = std::min<u_char>(r.get<u_char>(), 2); // @note older rows end before it: 0
    lens_layers = r.get<u_int>();                       // @note older rows end before these: 0 (natural pupils)
    lens_count = std::min<u_char>(r.get<u_char>(), 8);
    wrench_icon = std::max<short>(0, r.get<short>());   // @note older rows end before these: the classic wrench
    wrench_fg = std::max<short>(0, r.get<short>());
    if (legend_quest > 64) legend_quest = 0;
}

bool player_profile::seed_logged(short id) const noexcept
{
    if (id <= 0) return false;
    const std::size_t byte = (std::size_t)id / 8;
    return byte < seeds.size() && (seeds[byte] >> (id % 8)) & 1;
}

bool player_profile::log_seed(short id)
{
    if (id <= 0 || seed_logged(id)) return false;
    const std::size_t byte = (std::size_t)id / 8;
    if (byte >= 4096) return false;
    if (seeds.size() <= byte) seeds.resize(byte + 1, 0);
    seeds[byte] |= (u_char)(1 << (id % 8));
    return true;
}

int player_profile::seeds_logged() const noexcept
{
    int n = 0;
    for (u_char b : seeds) n += std::popcount((unsigned)b);
    return n;
}

int player_profile::achievement_count() const noexcept
{
    int n = 0;
    for (u_char b : achieved) n += std::popcount((unsigned)b);
    return n;
}

bool player_profile::ignores(int uid) const noexcept
{
    return std::ranges::find(ignored, uid) != ignored.end();
}

u_int player_profile::lens_color() const noexcept
{
    /*
      "This will give a light shade of red to the player's pupils. The more
      ... one use (maximum of 8), the darker the color gets." The layers'
      colours are mixed; one layer is a light shade, eight a deep one.
    */
    if (lens_count == 0) return 0;
    static constexpr int C[5][3]{ { 0, 0, 0 }, { 235, 40, 40 }, { 40, 200, 60 }, { 40, 110, 245 }, { 25, 25, 25 } };
    int t[3]{};
    for (int i = 0; i < lens_count; ++i)
    {
        const int k = std::clamp<int>((lens_layers >> (4 * i)) & 0xf, 1, 4);
        for (int c = 0; c < 3; ++c) t[c] += C[k][c];
    }
    const float u = (lens_count - 1) / 7.0f;
    int out[3]{};
    for (int c = 0; c < 3; ++c)
    {
        const float avg = t[c] / (float)lens_count;
        const float light = 255.0f + (avg - 255.0f) * 0.45f, dark = avg * 0.55f;
        out[c] = std::clamp((int)(light + (dark - light) * u), 0, 255);
    }
    return ((u_int)out[2] << 24) | ((u_int)out[1] << 16) | ((u_int)out[0] << 8) | 0xffu;
}
