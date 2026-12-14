import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized } from "@/lib/discord-link";
import { deletedOnDiscord, threadDeletionDone } from "@/lib/discord-support";

export const dynamic = "force-dynamic";

/**
 * A #support post is gone. `by: "discord"` - deleted on Discord: the ticket is
 * deleted too. `by: "site"` - the bot deleted it for a website deletion: the
 * note is cleared. Bot only (x-bot-secret).
 */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const b = (await req.json().catch(() => null)) as { threadId?: unknown; by?: unknown } | null;
  const threadId = typeof b?.threadId === "string" ? b.threadId : "";
  if (!DISCORD_ID.test(threadId)) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  if (b?.by === "site") {
    await threadDeletionDone(threadId);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: true, deleted: await deletedOnDiscord(threadId) });
}
