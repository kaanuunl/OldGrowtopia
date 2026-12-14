#include "pch.hpp"
#include <ctime>

#include "scheduler.hpp"

namespace
{
    using steady = std::chrono::steady_clock;
    struct job
    {
        steady::time_point due{};
        std::function<void()> run{};
    };
    std::vector<job> g_jobs{};
}

void scheduler::after(int seconds, std::function<void()> run)
{
    after_ms(std::max(0, seconds) * 1000, std::move(run));
}

void scheduler::after_ms(int ms, std::function<void()> run)
{
    g_jobs.push_back({ steady::now() + std::chrono::milliseconds(std::max(0, ms)), std::move(run) });
}

void scheduler::tick()
{
    if (g_jobs.empty()) return;
    const auto now = steady::now();

    /* Split first, then run: a running job may add new jobs */
    std::vector<job> due{};
    for (auto it = g_jobs.begin(); it != g_jobs.end(); )
    {
        if (it->due <= now) { due.push_back(std::move(*it)); it = g_jobs.erase(it); }
        else ++it;
    }
    for (job &j : due)
    {
        try { j.run(); }
        catch (const std::exception &e) { std::fprintf(stderr, "[scheduler] %s\n", e.what()); }
    }
}
