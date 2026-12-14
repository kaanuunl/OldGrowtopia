#pragma once
#include <functional>
#include <mysql/mysql.h>

/*
  BOOKKEEPING WRITES OFF THE GAME LOOP.

  The game loop owns `db` and waits for every statement it sends. On the VPS's
  virtual disk a write can stall for seconds (35 ms on average, live stalls of
  2-44 s, 2026-11-18..20): the public chat recorder's status row (every 2 s)
  and the site heartbeat froze the whole game that long, several times an hour
  - no movement, no chat, no punches for anyone.

  Writes the game never reads back (the chat log for the site, the site's
  heartbeat) go here instead: one worker thread with ITS OWN connection runs
  them in the order they were posted. The game loop only queues them.
*/
namespace db_async
{
    /**
     * Runs `job` on the worker's connection, after every job posted before it.
     * False when the job was not queued (the queue is full: the database has
     * been unreachable for a long time); the caller counts what it lost.
     */
    bool post(std::function<void(MYSQL*)> job);

    /**
     * Shutdown: lets the worker finish every queued job, then stops it and
     * closes its connection. Jobs it could not run (no connection) and jobs
     * posted afterwards run at once on the game's own connection, so nothing
     * queued is lost at exit.
     */
    void stop();
}
