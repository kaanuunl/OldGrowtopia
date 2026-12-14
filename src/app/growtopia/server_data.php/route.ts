import { NextResponse } from "next/server";
import { traceClientRequest } from "@/lib/client-request-trace";
import { discoveryData } from "@/lib/discovery-data.mjs";

/**
 * The Growtopia client's server discovery endpoint.
 *
 * When the client starts it POSTs to `growtopia1.com/growtopia/server_data.php`
 * and learns the game server's address from here. Without this response the
 * client cannot connect to any server.
 */

export const dynamic = "force-dynamic";

/** Logs the client's requests - to diagnose connection problems. */
const DEBUG = process.env.GAME_DEBUG === "1";


/**
 * Logs everything the client sends: headers and body.
 *
 * It is not possible to produce the right answer without knowing what the
 * client asks; while diagnosing, the full request is recorded.
 */
function logRequest(request: Request, method: string, body: string) {
  if (!DEBUG) return;

  const path = new URL(request.url).pathname;
  const lines = [`[discovery] ${method} ${path}`];

  for (const [key, value] of request.headers.entries()) {
    lines.push(`[discovery]   ${key}: ${value.slice(0, 140)}`);
  }

  lines.push(`[discovery]   body (${body.length} bytes): ${body.slice(0, 600) || "(empty)"}`);
  console.log(lines.join("\n"));
}

function respond() {
  const body = Buffer.from(discoveryData(), "utf8");

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      /**
       * Declaring the length explicitly is REQUIRED.
       *
       * Without it Node sends the response with `Transfer-Encoding: chunked`. The
       * Growtopia client uses a simple HTTP reader and cannot decode chunked
       * encoding.
       */
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}

/** The client sends a POST. */
export async function POST(request: Request) {
  let body = "";
  try {
    body = await request.text();
  } catch {
    body = "(unreadable)";
  }
  logRequest(request, "POST", body);
  traceClientRequest(request, "discovery-response", 200);
  return respond();
}

/** GET is open too so it can be checked from a browser. */
export async function GET(request: Request) {
  logRequest(request, "GET", "");
  traceClientRequest(request, "discovery-response", 200);
  return respond();
}
