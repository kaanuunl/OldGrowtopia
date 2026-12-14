import { NextResponse } from "next/server";
import { DISCORD_ID, botAuthorized } from "@/lib/discord-link";
import { memberView } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** One Discord account: its GrowID, rank, supporter tier, level and the ban/mute in force. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const discordId = new URL(req.url).searchParams.get("discordId") ?? "";
  if (!DISCORD_ID.test(discordId)) return NextResponse.json({ linked: false });
  return NextResponse.json(await memberView(discordId));
}
