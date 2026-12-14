"use server";

import { redirect } from "next/navigation";
import { revalidatePath, revalidateTag } from "next/cache";
import { db } from "@/lib/db";
import { isStaff } from "@/lib/roles";
import { logActivity, requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { itemAdminLabels } from "@/i18n/item-admin";
import type { FormState } from "@/lib/actions";
import { ITEM_CATEGORIES, MAX_IMAGE_BYTES, imageMimeOf, slugFor } from "@/lib/item-admin";

/*
  OLDPRICER ITEM EDITING (every staff member): rename an item, change its picture, category,
  rarity and description, or add a new item. An edited or added item gets `staffEdited`, so the
  catalogue seed run at every start keeps what staff set and never deletes it (prisma/seed.ts).

  The picture is one of three: kept, the game sprite of an item id (/items/id/<id>.png), or an
  uploaded file (PNG/GIF/WebP/JPEG up to 256 KB, checked by its first bytes - never SVG), stored
  in ItemImage and served at /api/item-image/<id>?v=<time>.
*/

type Fields = { name: string; category: string; rarity: number; description: string };

async function labels() {
  return itemAdminLabels((await getT()).locale);
}

function readFields(formData: FormData): Fields | null {
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  const category = String(formData.get("category") ?? "");
  const rarity = Number(formData.get("rarity") ?? 0);
  const description = String(formData.get("description") ?? "").trim();
  if (name.length < 1 || name.length > 60) return null;
  if (!(ITEM_CATEGORIES as readonly string[]).includes(category)) return null;
  if (!Number.isInteger(rarity) || rarity < 0 || rarity > 999) return null;
  if (description.length > 500) return null;
  return { name, category, rarity, description };
}

/** The picture the form asks for: undefined = keep, a path, or an error key. */
async function readPicture(formData: FormData, dbId: number | null): Promise<{ image?: string; upload?: { mime: string; data: Uint8Array<ArrayBuffer> }; error?: "imageBad" | "imageBig" | "gameIdBad" }> {
  const mode = String(formData.get("imageMode") ?? "keep");
  if (mode === "game") {
    const id = Number(formData.get("gameId") ?? "");
    if (!Number.isInteger(id) || id < 0 || id > 65535) return { error: "gameIdBad" };
    return { image: `/items/id/${id}.png` };
  }
  if (mode === "upload") {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { error: "imageBad" };
    if (file.size > MAX_IMAGE_BYTES) return { error: "imageBig" };
    const data = new Uint8Array(await file.arrayBuffer());
    const mime = imageMimeOf(data);
    if (!mime) return { error: "imageBad" };
    return { upload: { mime, data }, image: dbId === null ? undefined : `/api/item-image/${dbId}?v=${Date.now()}` };
  }
  return {};
}

async function staff() {
  const user = await requireUser();
  return isStaff(user.role) ? user : null;
}

export async function updateItemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const l = await labels();
  const user = await staff();
  if (!user) return { error: l.noPermission };

  const id = Number(formData.get("id") ?? "");
  const item = Number.isInteger(id) ? await db.item.findUnique({ where: { id } }) : null;
  if (!item) return { error: l.notFound };
  const fields = readFields(formData);
  if (!fields) return { error: l.invalid };
  const picture = await readPicture(formData, item.id);
  if (picture.error) return { error: l[picture.error] };

  await db.$transaction([
    ...(picture.upload
      ? [db.itemImage.upsert({ where: { itemId: item.id }, create: { itemId: item.id, ...picture.upload }, update: picture.upload })]
      : []),
    db.item.update({
      where: { id: item.id },
      data: { ...fields, ...(picture.image ? { image: picture.image, tracked: true } : null), staffEdited: true },
    }),
  ]);
  await logActivity(user.id, `Item edited on OldPricer: ${item.name}${fields.name !== item.name ? ` -> ${fields.name}` : ""}${picture.image ? " (new picture)" : ""}`, "PRICE");

  revalidateTag("items");
  revalidatePath(`/items/${item.slug}`);
  revalidatePath("/items");
  return { ok: l.saved };
}

export async function createItemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const l = await labels();
  const user = await staff();
  if (!user) return { error: l.noPermission };

  const fields = readFields(formData);
  if (!fields) return { error: l.invalid };
  const picture = await readPicture(formData, null);
  if (picture.error) return { error: l[picture.error] };

  const gameIdRaw = String(formData.get("itemId") ?? "").trim();
  const gameId = gameIdRaw === "" ? null : Number(gameIdRaw);
  if (gameId !== null && (!Number.isInteger(gameId) || gameId < 0 || gameId > 65535)) return { error: l.gameIdBad };
  if (gameId !== null && (await db.item.findUnique({ where: { itemId: gameId }, select: { id: true } }))) return { error: l.gameIdTaken };

  // A free slug from the name ("dirt", "dirt-2"...)
  const base = slugFor(fields.name) || "item";
  let slug = base;
  for (let n = 2; await db.item.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${base}-${n}`;

  const created = await db.item.create({
    data: {
      slug,
      ...fields,
      itemId: gameId,
      image: picture.image ?? (gameId !== null ? `/items/id/${gameId}.png` : ""),
      tracked: Boolean(picture.image || picture.upload),
      priceWl: 0,
      priceSource: "ADMIN",
      staffEdited: true,
    },
  });
  if (picture.upload) {
    await db.$transaction([
      db.itemImage.upsert({ where: { itemId: created.id }, create: { itemId: created.id, ...picture.upload }, update: picture.upload }),
      db.item.update({ where: { id: created.id }, data: { image: `/api/item-image/${created.id}?v=${Date.now()}` } }),
    ]);
  }
  await logActivity(user.id, `Item added on OldPricer: ${fields.name}`, "PRICE");

  revalidateTag("items"); // @note the price list's cached counts
  revalidatePath("/items");
  redirect(`/items/${slug}`);
}
