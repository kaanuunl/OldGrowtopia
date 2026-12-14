import { NextResponse } from "next/server";
import { worldPicture } from "@/lib/world-render";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * /worlds/<name>.png - the picture of a world taken with /renderworld in the
 * game (Growtopia's world renders live at the same kind of public address:
 * the world's name in lowercase). Public, like Growtopia's: the in-game
 * dialog warns the owner before the picture is taken.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const match = /^([A-Za-z0-9]{1,24})\.png$/.exec(file);
  if (!match) return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const picture = await worldPicture(match[1].toUpperCase()).catch(() => null);
  if (!picture) {
    return new NextResponse("This world hasn't been rendered yet. Its owner can type /renderworld in the game.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  }
  return new NextResponse(new Uint8Array(picture.png), {
    headers: {
      "Content-Type": "image/png",
      /* A picture drawn while a texture was unreachable is drawn again on the next request: no cache may keep it */
      "Cache-Control": picture.complete ? "public, max-age=300" : "no-store",
      "Last-Modified": new Date(picture.renderedAt * 1000).toUTCString(),
      "X-Content-Type-Options": "nosniff",
    },
  });
}
