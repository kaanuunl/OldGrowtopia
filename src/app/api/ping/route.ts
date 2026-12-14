import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Very light ping endpoint. The client measures the round-trip time and
 * shows the real latency (ms). Open to everyone.
 */
export function GET() {
  return new NextResponse(String(Date.now()), {
    headers: {
      "content-type": "text/plain",
      "cache-control": "no-store, no-cache, must-revalidate",
    },
  });
}
