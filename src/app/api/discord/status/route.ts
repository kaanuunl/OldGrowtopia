import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { serverStatusView } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** The #server-status message and the announcements: server up, players, maintenance, events, the latest news. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await serverStatusView());
}
