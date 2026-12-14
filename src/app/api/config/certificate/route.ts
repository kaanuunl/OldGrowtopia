import { NextResponse } from "next/server";
import { CA_FILENAME, discoveryCa } from "@/lib/discovery-ca";

/**
 * The OldGrowtopia certificate players install (iOS, macOS, Windows).
 *
 *   /api/config/certificate
 *
 * `application/x-x509-ca-cert` makes iOS Safari offer it as a profile to
 * install. Only the public certificate is served (see discovery-ca.ts).
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const ca = discoveryCa();
  if (!ca) {
    return new NextResponse("The certificate is not available right now.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new NextResponse(ca.pem, {
    status: 200,
    headers: {
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": `inline; filename="${CA_FILENAME}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
