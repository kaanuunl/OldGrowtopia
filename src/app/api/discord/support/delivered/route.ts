import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized } from "@/lib/discord-link";
import { markDelivered } from "@/lib/discord-support";

export const dynamic = "force-dynamic";

/** The bot posted a website reply on Discord. Bot only (x-bot-secret). */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const b = (await req.json().catch(() => null)) as { id?: unknown; messageId?: unknown } | null;
  const id = typeof b?.id === "string" ? b.id.slice(0, 64) : "";
  const messageId = typeof b?.messageId === "string" ? b.messageId : "";
  if (!id || !DISCORD_ID.test(messageId)) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  return NextResponse.json({ ok: await markDelivered(id, messageId) });
}
