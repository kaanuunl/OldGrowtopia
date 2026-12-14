#include "pch.hpp"
#include "database/database_config.hpp"
#include "db_async.hpp"

#include <condition_variable>
#include <cstdio>
#include <deque>
#include <mutex>

namespace
{
    using job_t = std::function<void(MYSQL*)>;

    /* About an hour of the chat recorder and the heartbeat with the database away; beyond that a job is refused (and counted by its caller). */
    constexpr std::size_t QUEUE_LIMIT = 4096;

    std::mutex lock{};
    std::condition_variable wake{};
    std::deque<job_t> queue{};
    std::thread *worker = nullptr; // @note never destroyed while running: a joinable std::thread destroyed at exit would call std::terminate
    bool stopping = false, stopped = false;

    MYSQL *open_connection()
    {
        MYSQL *c = mysql_init(nullptr);
        if (!c) return nullptr;
        const my_bool reconnect = 1;
        mysql_options(c, MYSQL_OPT_RECONNECT, &reconnect);
        mysql_options(c, MYSQL_SET_CHARSET_NAME, "utf8mb4");
        /* Generous: a slow disk only delays the worker; a dead server can't hold it (and the shutdown) forever */
        const unsigned seconds = 120;
        mysql_options(c, MYSQL_OPT_CONNECT_TIMEOUT, &seconds);
        mysql_options(c, MYSQL_OPT_READ_TIMEOUT, &seconds);
        mysql_options(c, MYSQL_OPT_WRITE_TIMEOUT, &seconds);
        if (!mysql_real_connect(c, gDb_config.host.c_str(), gDb_config.user.c_str(), gDb_config.passwd.c_str(),
                                gDb_config.name.c_str(), gDb_config.port, nullptr, 0ul))
        {
            std::fprintf(stderr, "[db-async] connect failed: %s\n", mysql_error(c));
            mysql_close(c);
            return nullptr;
        }
        return c;
    }

    void run()
    {
        mysql_thread_init();
        MYSQL *c = nullptr;
        std::unique_lock guard(lock);
        for (;;)
        {
            wake.wait(guard, [] { return stopping || !queue.empty(); });
            if (queue.empty()) break; // @note stopping, everything done
            if (!c)
            {
                guard.unlock();
                c = open_connection();
                guard.lock();
                if (!c)
                {
                    if (stopping) break; // @note stop() runs what is left on the game's connection
                    wake.wait_for(guard, std::chrono::seconds(2), [] { return stopping; });
                    continue;
                }
            }
            job_t job = std::move(queue.front());
            queue.pop_front();
            guard.unlock();
            try { job(c); }
            catch (const std::exception &error) { std::fprintf(stderr, "[db-async] job threw: %s\n", error.what()); }
            catch (...) { std::fprintf(stderr, "[db-async] job threw\n"); }
            guard.lock();
        }
        guard.unlock();
        if (c) mysql_close(c);
        mysql_thread_end();
    }
}

bool db_async::post(job_t job)
{
    {
        std::lock_guard guard(lock);
        if (!stopped)
        {
            if (queue.size() >= QUEUE_LIMIT) return false;
            queue.push_back(std::move(job));
            if (!worker) worker = new std::thread(run); // @note started on first use: after mysql_connect() set the library up
            wake.notify_one();
            return true;
        }
    }
    job(db); // @note after stop(): at once, on the game's connection
    return true;
}

void db_async::stop()
{
    std::thread *running = nullptr;
    {
        std::lock_guard guard(lock);
        stopping = true;
        stopped = true;
        running = worker;
        wake.notify_all();
    }
    if (running)
    {
        running->join();
        delete running;
    }
    std::deque<job_t> left{};
    {
        std::lock_guard guard(lock);
        worker = nullptr;
        left.swap(queue);
    }
    for (job_t &job : left) job(db);
}
