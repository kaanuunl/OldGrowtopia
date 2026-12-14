import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { allMembers } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** Every linked account - the bot's role and moderation sync. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ members: await allMembers() });
}
