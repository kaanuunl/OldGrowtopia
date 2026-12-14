#pragma once

#include <functional>

/*
  SCHEDULED JOBS - example: /kickall runs 5 seconds later.

  The main loop's `enet_host_service` returns at least once a second, so `tick`
  is called from there; jobs run on the same thread (the MariaDB connection
  and the world list belong to a single thread).
*/
namespace scheduler
{
    /** Runs `job` after `seconds` seconds. */
    extern void after(int seconds, std::function<void()> job);

    /** Runs `job` after `ms` milliseconds (the main loop ticks at least every 100 ms). */
    extern void after_ms(int ms, std::function<void()> job);

    /** Runs the jobs that are due. */
    extern void tick();
}
