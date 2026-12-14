import { NextResponse } from "next/server";
import { GT_DOMAINS } from "@/lib/client-configs";
import { WINDOWS_FILENAME, discoveryCa, windowsInstaller } from "@/lib/discovery-ca";

/**
 * One-click Windows setup: trusts the certificate and writes the hosts lines.
 *
 *   /api/config/windows
 */

export const dynamic = "force-dynamic";

const GAME_HOST = process.env.GAME_PUBLIC_HOST ?? "127.0.0.1";

export async function GET() {
  const ca = discoveryCa();
  if (!ca) {
    return new NextResponse("The setup file is not available right now.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new NextResponse(windowsInstaller(GAME_HOST, GT_DOMAINS, ca), {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${WINDOWS_FILENAME}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
