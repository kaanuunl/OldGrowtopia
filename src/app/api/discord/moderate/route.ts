import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized } from "@/lib/discord-link";
import { DISCORD_ACTIONS, moderateFromDiscord, type DiscordAction } from "@/lib/discord-moderation";

export const dynamic = "force-dynamic";

/**
 * The bot's staff commands (/ban /unban /mute /unmute /kick). The actor is
 * the site account linked to the Discord account that typed it; the site
 * checks the rank exactly like the staff panel. Bot only (x-bot-secret).
 */
export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const actorDiscordId = typeof body?.actorDiscordId === "string" ? body.actorDiscordId : "";
  const action = typeof body?.action === "string" ? body.action : "";
  const growId = typeof body?.growId === "string" ? body.growId : "";
  const minutes = typeof body?.minutes === "number" ? body.minutes : 0;
  const reason = typeof body?.reason === "string" ? body.reason : "";
  if (!DISCORD_ID.test(actorDiscordId) || !(DISCORD_ACTIONS as readonly string[]).includes(action))
    return NextResponse.json({ ok: false, message: "Bad request." }, { status: 400 });
  return NextResponse.json(await moderateFromDiscord({ actorDiscordId, action: action as DiscordAction, growId, minutes, reason }));
}
