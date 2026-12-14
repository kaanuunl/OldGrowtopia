import { NextResponse } from "next/server";
import { traceClientRequest } from "@/lib/client-request-trace";

/**
 * "Remember me" token check - the client's first address.
 *
 * The client POSTs the saved token here. It is sent on to the real
 * verification address with a 307 (body preserved) - this is the flow the
 * client expects. This path used to fall into the generic `/player/...`
 * catcher and got a 302 to the login page; the client showed that as
 * "Could not verify your login".
 */
export const dynamic = "force-dynamic";

const DEBUG = process.env.GAME_DEBUG === "1";

export function POST(request: Request) {
  traceClientRequest(request, "refresh-token-redirect", 307);
  if (DEBUG) {
    const ua = (request.headers.get("user-agent") ?? "-").slice(0, 50);
    console.log(`[login] checktoken hop ${new URL(request.url).search} ua=${ua}`);
  }
  return new NextResponse(null, {
    status: 307,
    headers: { Location: "/player/growid/validate/checktoken", "Cache-Control": "no-store" },
  });
}
