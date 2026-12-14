import { NextResponse } from "next/server";
import { avatarVersion } from "@/lib/game-db";
import { avatarPng } from "@/lib/avatar-of";

export const dynamic = "force-dynamic";

/**
 * The player's in-game profile picture (head portrait) - PNG.
 *
 * Shown in the middle of the level ring in the profile box. What they wear
 * comes from the game database (`peer.clothing`), the textures from the
 * game's own files; the page polls `?meta=1` and swaps the picture as soon
 * as the clothing changes in the game.
 */
export async function GET(req: Request, { params }: { params: Promise<{ growId: string }> }) {
  const { growId } = await params;
  // Next has decoded the route parameter already; decoding twice can throw.
  if (!/^[a-zA-Z0-9_]{3,18}$/.test(growId)) return new NextResponse(null, { status: 404 });
  const name = growId;

  /* `?meta=1`: only the look's version - the open page polls it and swaps the picture when the clothing changes in the game */
  if (new URL(req.url).searchParams.has("meta")) {
    return NextResponse.json({ v: await avatarVersion(name) }, { headers: { "Cache-Control": "no-store" } });
  }

  const png = await avatarPng(name);
  if (!png) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=5", // @note follows the game's clothing within seconds
    },
  });
}
