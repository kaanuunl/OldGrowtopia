import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/*
  The in-game store's membership buttons open this address
  (server/include/action/store.cpp). Memberships are sold in the Market now.
*/
export default async function PremiumPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const { item } = await searchParams;
  const chosen = item && /^[a-z0-9_]{1,24}$/i.test(item) ? `?item=${encodeURIComponent(item)}` : "";
  redirect(`/market${chosen}#memberships`);
}
