import "server-only";
import { db } from "@/lib/db";

/**
 * SITE SETTINGS (AppSetting) - keys staff change from the panel.
 *
 *   chat.enabled         "1" / "0"  is the global chat open
 *   store.exchangePacks  JSON  OldToken prices of the in-game currency packs (store-config.ts)
 *   store.tokenPacks     JSON  EUR prices of the OldToken packs (store-config.ts)
 *   quests.rewards       JSON  quest rewards in quarter OldToken (quests.ts)
 */
export async function getSetting(key: string): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export async function chatEnabled(): Promise<boolean> {
  return (await getSetting("chat.enabled")) !== "0";
}
