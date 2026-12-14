import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { credit, runLedger, spend } from "@/lib/ledger";
import { tokenCents } from "@/lib/tokens";

/**
 * The in-game store's packs, sold here for OldToken (1 OT = EUR 1).
 *
 *   - Memberships: Royal Grow Pass and the Subscription (VIP) tokens. The game delivers the token;
 *     using it on yourself starts the perks (server/include/action/dialog_return/premium.cpp).
 *   - Dungeon Pass and the Scrolls Value Pack: the items themselves.
 *   - Gem packs and Road To Glory: gems straight to the player, plus the bonus items. Their World
 *     Locks go into the World Lock wallet (= the backpack's locks, 200 of each at most).
 *
 * Contents follow the store button pictures (public/store, scripts/extract-store-art.py); gem pack
 * prices follow the currency exchange (200,000 Gems = 0.01 OT) with a little for the bonus items.
 * Road To Glory's level rewards (24,000,000 Gems in all) come at once, as the real one does for a
 * player over level 50. The in-game store's buttons open /panel/premium?item=<id>.
 */
export type PremiumGroup = "pass" | "vip" | "gems";
type Grant = { itemId: number; count: number };
export type PremiumProductDef = {
  id: string;
  group: PremiumGroup;
  name: string;
  tokens: number;
  /** The item the card shows when there is no store picture */
  icon: number;
  /** public/store/<id>.png exists */
  art: boolean;
  items: readonly Grant[];
  gems: number;
  worldLocks: number;
  /** Perk list in i18n/premium (memberships only) */
  perks?: "royal" | "subscription";
  /** Subscription days (VIP tokens) */
  days?: number;
};

const GROWTOKEN = 1486;
const MEGAPHONE = 2480;

export const PREMIUM_PRODUCTS: readonly PremiumProductDef[] = [
  { id: "royal_pass", group: "pass", name: "Royal Grow Pass", tokens: 10, icon: 11304, art: true, items: [{ itemId: 11304, count: 1 }], gems: 0, worldLocks: 0, perks: "royal" },
  { id: "dungeon_pass", group: "pass", name: "Dungeon Pass", tokens: 5, icon: 15144, art: true, items: [{ itemId: 15144, count: 1 }], gems: 0, worldLocks: 0 },
  { id: "scrolls_pack", group: "pass", name: "Scrolls Value Pack", tokens: 1, icon: 14730, art: true, items: [{ itemId: 14730, count: 20 }], gems: 0, worldLocks: 0 },
  { id: "road_to_glory", group: "gems", name: "Road To Glory", tokens: 2, icon: 112, art: true, items: [], gems: 24_000_000, worldLocks: 0 },
  { id: "gems_abundance", group: "gems", name: "Gem Abundance", tokens: 1.5, icon: 112, art: true, items: [{ itemId: GROWTOKEN, count: 10 }, { itemId: MEGAPHONE, count: 5 }], gems: 17_500_000, worldLocks: 3_680 },
  { id: "gems_bounty", group: "gems", name: "Gem Bounty", tokens: 0.75, icon: 112, art: true, items: [{ itemId: GROWTOKEN, count: 6 }, { itemId: MEGAPHONE, count: 3 }], gems: 9_000_000, worldLocks: 2_100 },
  { id: "gems_rain", group: "gems", name: "It's Rainin' Gems", tokens: 0.25, icon: 112, art: true, items: [{ itemId: GROWTOKEN, count: 2 }, { itemId: MEGAPHONE, count: 1 }], gems: 2_500_000, worldLocks: 630 },
  { id: "gems_fountain", group: "gems", name: "Gem Fountain", tokens: 0.1, icon: 112, art: true, items: [{ itemId: GROWTOKEN, count: 1 }], gems: 900_000, worldLocks: 260 },
  { id: "gems_chest", group: "gems", name: "Chest o' Gems", tokens: 0.05, icon: 112, art: true, items: [], gems: 250_000, worldLocks: 84 },
  { id: "sub_3d", group: "vip", name: "3-Day Subscription", tokens: 1, icon: 6856, art: true, items: [{ itemId: 6856, count: 1 }], gems: 0, worldLocks: 0, perks: "subscription", days: 3 },
  { id: "sub_14d", group: "vip", name: "14-Day Subscription", tokens: 3, icon: 6858, art: true, items: [{ itemId: 6858, count: 1 }], gems: 0, worldLocks: 0, perks: "subscription", days: 14 },
  { id: "sub_30d", group: "vip", name: "30-Day Subscription", tokens: 5, icon: 8186, art: true, items: [{ itemId: 8186, count: 1 }], gems: 0, worldLocks: 0, perks: "subscription", days: 30 },
  { id: "365d", group: "vip", name: "1-Year Subscription", tokens: 50, icon: 8188, art: true, items: [{ itemId: 8188, count: 1 }, { itemId: GROWTOKEN, count: 33 }], gems: 0, worldLocks: 0, perks: "subscription", days: 365 },
];

export type PremiumProduct = PremiumProductDef;

export function premiumProduct(id: string): PremiumProduct | null {
  return PREMIUM_PRODUCTS.find((p) => p.id === id) ?? null;
}

/**
 * Payment, the World Lock credit and the durable game deliveries commit together. The main grant
 * (the first item, or the gems) refunds the token price once if the game rejects it.
 */
export async function purchasePremium(user: { id: string; growId: string }, product: PremiumProduct) {
  const ref = randomUUID();
  return runLedger(() => db.$transaction(async (tx) => {
    await spend(tx, user.id, "oldTokens", product.tokens);
    if (product.worldLocks) await credit(tx, user.id, "worldLocks", product.worldLocks);
    let refundable = true;
    const refund = () => {
      if (!refundable) return {};
      refundable = false;
      return { refundUserId: user.id, refundTokenCents: tokenCents(product.tokens)! };
    };
    if (product.gems) {
      await tx.delivery.create({ data: { growId: user.growId, gems: product.gems, reason: product.name, ref: `premium:${ref}:gems`, ...refund() } });
    }
    for (const [i, g] of product.items.entries()) {
      await tx.delivery.create({ data: {
        growId: user.growId, itemId: g.itemId, itemCount: g.count, reason: product.name, ref: `premium:${ref}${i ? `:${i}` : ""}`, ...refund(),
      } });
    }
    // Order amounts are whole numbers: a pack under 1 OT keeps its exact price in the label
    const whole = Number.isInteger(product.tokens);
    await tx.order.create({ data: {
      userId: user.id, kind: "PREMIUM", label: whole ? product.name : `${product.name} (${product.tokens} OT)`,
      tokens: Math.round(product.tokens), amountEur: Math.round(product.tokens),
    } });
    await tx.activityLog.create({ data: { userId: user.id, kind: "TOKEN", message: `${product.tokens} OldToken -> ${product.name} (delivery queued)` } });
  }));
}
