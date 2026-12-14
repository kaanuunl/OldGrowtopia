import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { onlinePlayers } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** The bot's /online: how many are playing and who (invisible staff are never listed). Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await onlinePlayers());
}
