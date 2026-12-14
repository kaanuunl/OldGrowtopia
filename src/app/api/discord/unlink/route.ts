import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized, unlinkDiscord } from "@/lib/discord-link";

export const dynamic = "force-dynamic";

/** The bot's /unlink: the Discord account lets go of its GrowID. Bot only (x-bot-secret). */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as { discordId?: unknown } | null;
  const discordId = typeof body?.discordId === "string" ? body.discordId : "";
  if (!DISCORD_ID.test(discordId) || !(await unlinkDiscord(discordId))) return NextResponse.json({ ok: false, error: "not_linked" });
  return NextResponse.json({ ok: true });
}
