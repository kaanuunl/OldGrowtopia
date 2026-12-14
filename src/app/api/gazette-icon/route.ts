import { NextResponse } from "next/server";
import { renderItemIcon } from "@/lib/avatar";

export const dynamic = "force-dynamic";

/**
 * The gazette's icon - PNG.
 *
 * The Newspaper (item 5016) the game puts next to "The OldGrowtopia Gazette"
 * and every "What's new" line, drawn from the game's own texture. The
 * Newspaper is a hand item, small in a corner of its cell, so it is cropped
 * and enlarged like the game's icon.
 */
export async function GET() {
  const png = await renderItemIcon({ textureFile: "player_handitem4.rttex", textureX: 4, textureY: 6 }, 2, true).catch(() => null);
  if (!png) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
