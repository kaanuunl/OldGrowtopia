import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized, linkDiscord } from "@/lib/discord-link";

export const dynamic = "force-dynamic";

/**
 * The bot's /link CODE: links the Discord account that typed it to the
 * account the code was made for (Settings > Discord). Bot only (x-bot-secret).
 */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as { code?: unknown; discordId?: unknown; discordTag?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  const discordId = typeof body?.discordId === "string" ? body.discordId : "";
  const discordTag = typeof body?.discordTag === "string" ? body.discordTag : "";
  if (!DISCORD_ID.test(discordId)) return NextResponse.json({ ok: false, error: "invalid_code" }, { status: 400 });
  return NextResponse.json(await linkDiscord(code, discordId, discordTag));
}
