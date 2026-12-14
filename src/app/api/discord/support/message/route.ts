import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized } from "@/lib/discord-link";
import { messageFromDiscord } from "@/lib/discord-support";

export const dynamic = "force-dynamic";

/** A message inside a Discord #support post: added to its ticket. Bot only (x-bot-secret). */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string) => (typeof b?.[k] === "string" ? (b[k] as string) : "");
  const discordId = str("discordId"), threadId = str("threadId"), messageId = str("messageId");
  if (!DISCORD_ID.test(discordId) || !DISCORD_ID.test(threadId) || !DISCORD_ID.test(messageId)) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  return NextResponse.json(await messageFromDiscord({ discordId, threadId, messageId, text: str("text") }));
}
