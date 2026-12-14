import { NextResponse } from "next/server";
import { botAuthorized } from "@/lib/discord-link";
import { priceSearch } from "@/lib/discord-api";

export const dynamic = "force-dynamic";

/** The bot's /price: the best five item matches with their market price in World Locks. Bot only. */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await priceSearch(new URL(req.url).searchParams.get("q") ?? ""));
}
