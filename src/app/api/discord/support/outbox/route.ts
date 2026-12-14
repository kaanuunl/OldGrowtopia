import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { pendingThreadDeletions, supportOutbox } from "@/lib/discord-support";

export const dynamic = "force-dynamic";

/** Staff replies written on the website that the bot still has to post on Discord, and tickets deleted there whose post it must delete. Bot only (x-bot-secret). */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ replies: await supportOutbox(), deletions: await pendingThreadDeletions() });
}
