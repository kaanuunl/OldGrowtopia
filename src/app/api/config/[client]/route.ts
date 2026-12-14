import { NextResponse } from "next/server";
import { CONFIGS, isClientId } from "@/lib/client-configs";

/**
 * Serves the client configuration files.
 *
 *   /api/config/surge         Surge profile
 *   /api/config/shadowrocket  Shadowrocket
 *   /api/config/quantumult    Quantumult X
 *   /api/config/loon          Loon
 *   /api/config/hosts         plain hosts lines
 *
 * The apps download this address directly; the content is plain text.
 */

export const dynamic = "force-dynamic";

const GAME_HOST = process.env.GAME_PUBLIC_HOST ?? "127.0.0.1";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ client: string }> },
) {
  const { client } = await params;

  if (!isClientId(client)) {
    return new NextResponse("Unknown client.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const config = CONFIGS[client];

  return new NextResponse(config.body(GAME_HOST), {
    status: 200,
    headers: {
      "Content-Type": config.contentType,
      // So the apps can download the file
      "Content-Disposition": `inline; filename="${config.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
