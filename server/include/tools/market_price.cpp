#include "pch.hpp"

#include "market_price.hpp"

namespace
{
    constexpr short WORLD_LOCK = 242, DIAMOND_LOCK = 1796, BLUE_GEM_LOCK = 7188;
    constexpr std::time_t WINDOW = 30 * 24 * 60 * 60; // @note sales older than 30 days don't count
    constexpr std::size_t MIN_SALES = 3;               // @note fewer sales than this: "not enough data"
    constexpr double FAIR_BAND = 10.0;                  // @note within 10% of the average is "fair"

    std::unordered_map<short, double> g_average{};
    std::time_t g_loaded{};

    std::vector<std::vector<std::string>> rows(const std::string &sql)
    {
        std::vector<std::vector<std::string>> out{};
        if (mysql_query(db, sql.c_str())) return out;
        if (MYSQL_RES *result = mysql_store_result(db))
        {
            const unsigned n = mysql_num_fields(result);
            while (MYSQL_ROW row = mysql_fetch_row(result))
            {
                std::vector<std::string> r(n);
                for (unsigned i = 0; i < n; ++i) r[i] = row[i] ? row[i] : "";
                out.push_back(std::move(r));
            }
            mysql_free_result(result);
        }
        return out;
    }

    long long lock_value(short id)
    {
        switch (id)
        {
            case WORLD_LOCK: return 1;
            case DIAMOND_LOCK: return 100;
            case BLUE_GEM_LOCK: return 10'000;
            default: return 0;
        }
    }
}

void market::record_sale(short item, int count, long long wls, const char *source)
{
    if (item <= 0 || count <= 0 || wls <= 0 || lock_value(item) != 0) return;
    mysql_query(db, std::format("INSERT INTO market_sales (item_id, count, wls, source, sold_at) VALUES ({}, {}, {}, '{}', {})",
        item, count, wls, source, (long long)std::time(nullptr)).c_str());
}

void market::record_trade(const std::vector<::slot> &gave, const std::vector<::slot> &got)
{
    /* One side only locks, the other one kind of item: that's a price */
    auto locks_only = [](const std::vector<::slot> &offer) {
        long long total = 0;
        for (const ::slot &s : offer)
        {
            if (lock_value(s.id) == 0) return 0LL;
            total += lock_value(s.id) * s.count;
        }
        return total;
    };
    auto single_item = [](const std::vector<::slot> &offer) -> const ::slot* {
        return (offer.size() == 1 && lock_value(offer[0].id) == 0 && offer[0].count > 0) ? &offer[0] : nullptr;
    };
    if (const long long wls = locks_only(gave); wls > 0)
        if (const ::slot *s = single_item(got)) record_sale(s->id, s->count, wls, "trade");
    if (const long long wls = locks_only(got); wls > 0)
        if (const ::slot *s = single_item(gave)) record_sale(s->id, s->count, wls, "trade");
}

void market::refresh(bool force)
{
    const std::time_t moment = std::time(nullptr);
    if (!force && moment - g_loaded < 60) return;
    g_loaded = moment;

    /* The median of the per-item prices of each sale (one odd trade can't move it) */
    std::unordered_map<short, std::vector<double>> unit{};
    for (const auto &r : rows(std::format("SELECT item_id, count, wls FROM market_sales WHERE sold_at > {} ORDER BY id DESC LIMIT 50000", (long long)(moment - WINDOW))))
    {
        const int count = atoi(r[1].c_str());
        if (count > 0) unit[(short)atoi(r[0].c_str())].push_back(atof(r[2].c_str()) / count);
    }
    std::unordered_map<short, double> average{};
    for (auto &[item, prices] : unit)
    {
        if (prices.size() < MIN_SALES) continue;
        std::ranges::sort(prices);
        const std::size_t mid = prices.size() / 2;
        average[item] = prices.size() % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2.0;
    }
    /* Prices the site's community or staff set win */
    for (const auto &r : rows("SELECT item_id, price_wl FROM item_prices WHERE price_wl > 0"))
        average[(short)atoi(r[0].c_str())] = atof(r[1].c_str());
    g_average = std::move(average);
}

double market::average(short item)
{
    refresh();
    auto it = g_average.find(item);
    return it != g_average.end() ? it->second : 0.0;
}

std::string market::price_check(short item, int price)
{
    const double avg = average(item);
    if (avg <= 0.0) return "`8Price check: not enough sales of this item yet.``";
    if (price == 0) return "`8Price check: this machine is not selling.``";
    const double unit = price > 0 ? (double)price : 1.0 / (double)-price; // @note World Locks per item
    const double diff = (unit - avg) / avg * 100.0;
    if (std::abs(diff) <= FAIR_BAND) return "`2Price check:`` this is a `2fair price``.";
    const long long pct = std::llround(std::abs(diff));
    return diff < 0 ? std::format("`2Price check:`` `2{}% below`` the average price.", pct)
                    : std::format("`4Price check:`` `4{}% above`` the average price.", pct);
}
