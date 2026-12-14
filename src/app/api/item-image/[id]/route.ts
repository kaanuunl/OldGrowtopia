import { db } from "@/lib/db";

/*
  A picture staff uploaded for an item (lib/item-admin-actions). The address carries ?v=<time>,
  so a new upload is a new address and this one can be cached for good. Only the types the
  upload accepted (checked by their bytes) are ever stored; nosniff keeps browsers to that type.
*/
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) return new Response("Not found", { status: 404 });
  const image = await db.itemImage.findUnique({ where: { itemId: id } });
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
