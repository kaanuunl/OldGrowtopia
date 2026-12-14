import { NextResponse } from "next/server";
import { renderItemIcon } from "@/lib/avatar";
import { TITLE_ICONS } from "@/lib/titles";

export const dynamic = "force-dynamic";

/**
 * Title icon - PNG.
 *
 * The image drawn next to the name for a title in the game (TitleIconID).
 * Only items in the title table, drawn from the game's own texture.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tex = TITLE_ICONS.get(Number((await params).id));
  const png = tex ? await renderItemIcon(tex).catch(() => null) : null;
  if (!png) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
