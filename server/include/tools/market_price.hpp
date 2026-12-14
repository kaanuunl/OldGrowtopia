#pragma once

/*
  THE MULTIVERSAL ECONOMY (Growtopia DigiVend price check).

  Growtopia's DigiVend tells its owner and its buyers whether a price is fair,
  above or below the average - as a percentage, never the price itself. The
  average comes from what really changed hands: Vending Machine / DigiVend
  purchases and trades of one kind of item for nothing but locks.

  A price set on the site by the community vote or by staff wins over the
  sales: the site copies those into `item_prices` (src/lib/item-price-sync.ts).
*/
namespace market
{
    /** `count` of `item` changed hands for `wls` World Locks ("vend" or "trade"). */
    extern void record_sale(short item, int count, long long wls, const char *source);

    /** The locks-only side of a trade for one kind of item becomes a sale. */
    extern void record_trade(const std::vector<::slot> &gave, const std::vector<::slot> &got);

    /** World Locks per item (median of the last 30 days' sales, or the site's price); 0 = not enough data. */
    extern double average(short item);

    /** Reloads the averages - keeps its own one-minute interval (call often). */
    extern void refresh(bool force = false);

    /** The DigiVend line: "fair price" / "25% below the average" / not enough data. */
    extern std::string price_check(short item, int price);
}
