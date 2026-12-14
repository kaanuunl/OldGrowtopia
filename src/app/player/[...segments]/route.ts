import { NextResponse } from "next/server";
import { traceClientRequest } from "@/lib/client-request-trace";

/**
 * Catches every address the game client asks for under `/player/...`.
 *
 * Depending on its version the client may request the login page from
 * different paths. This catcher both logs the request (to see which path it
 * asked for) and redirects to the login page - so the player sees the login
 * screen even when the path does not match.
 *
 * The known paths (`/player/login/dashboard`, `/player/growid/login/validate`)
 * are defined in their own files; Next.js matches those first.
 */

export const dynamic = "force-dynamic";

const DEBUG = process.env.GAME_DEBUG === "1";
const DASHBOARD = "/player/login/dashboard";

function handle(request: Request, method: string, segments: string[]) {
  traceClientRequest(request, "unknown-player-redirect", 302);
  const path = "/player/" + segments.join("/");

  if (DEBUG) {
    const ua = (request.headers.get("user-agent") ?? "-").slice(0, 50);
    console.log(`[login] ${method} ${path} ua=${ua}`);
  }

  // Relative redirect: behind a proxy `request.url` shows the local address
  // (127.0.0.1:3000), and building an absolute URL would produce the wrong target.
  return new NextResponse(null, {
    status: 302,
    headers: { Location: DASHBOARD, "Cache-Control": "no-store" },
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ segments: string[] }> },
) {
  const { segments } = await params;
  return handle(request, "GET", segments);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ segments: string[] }> },
) {
  const { segments } = await params;
  return handle(request, "POST", segments);
}
