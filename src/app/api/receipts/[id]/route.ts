import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { imageSize, sniff, RECEIPT_MAX_BYTES, RECEIPT_MAX_PIXELS, RECEIPT_MAX_SIDE, RECEIPT_MIN_SIDE } from "@/lib/receipt";

/**
 * Serves the payment image.
 *
 * The image is PROOF OF PAYMENT: a name, account number or amount may be
 * visible on it. So it is not public - only
 *   - the user who created the request (their own upload)
 *   - the founder (DEVELOPER; the approving party)
 * can see it. The id is unguessable (cuid) but is not an authorization on its
 * own; access is checked explicitly here.
 */

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return new NextResponse(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const { id } = await params;

  const request = await db.topUpRequest.findUnique({
    where: { id },
    select: { userId: true, receipt: true },
  });

  if (!request?.receipt) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const allowed = request.userId === user.id || isDeveloper(user.role);
  if (!allowed) {
    /*
     * Returns 404, not 403.
     *
     * Saying "you have no permission" would confirm that a receipt EXISTS under
     * that id; such a confirmation gives information to someone probing ids.
     */
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const body = new Uint8Array(request.receipt);
  const mime = sniff(body);
  const size = mime ? imageSize(body, mime) : null;
  // Historic uploads must meet the same safety bounds as new receipts.
  if (!mime || !size || body.byteLength > RECEIPT_MAX_BYTES ||
      size.width < RECEIPT_MIN_SIDE || size.height < RECEIPT_MIN_SIDE ||
      size.width > RECEIPT_MAX_SIDE || size.height > RECEIPT_MAX_SIDE ||
      size.width * size.height > RECEIPT_MAX_PIXELS) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
