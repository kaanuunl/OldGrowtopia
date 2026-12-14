import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { worldView } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** The bot's /world: the owner and who is in it now. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await worldView(new URL(req.url).searchParams.get("name") ?? ""));
}
