import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { profileView } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** The bot's /profile: a player's level, rank, titles, where they are and their in-game head. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await profileView(new URL(req.url).searchParams.get("growId") ?? ""));
}
