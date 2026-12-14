import "server-only";
import { db } from "@/lib/db";
import { gameLook } from "@/lib/game-db";
import { renderAvatar, renderAvatarBody, DEFAULT_SKIN, type AvatarLook, type RenderPart, type Worn } from "@/lib/avatar";
import RENDERERS from "@/lib/data/item-renderers.json";

/** The game's clothing renderers by item id (scripts/gen-item-renderers.py) */
const renderers = RENDERERS as unknown as Record<string, RenderPart[]>;

/**
 * What the player wears in the game database, ready to draw; `body` adds the
 * pants, the shoes and the hand item (only the full figure shows them).
 */
async function lookOf(growId: string, body: boolean): Promise<AvatarLook> {
  const look = (await gameLook(growId)) ?? { clothing: Array(10).fill(0), skinColor: 0 };
  // @note clothing slots as the game numbers them: 0 hat, 1 shirt, 2 pants, 3 feet, 4 face, 5 hand, 6 back, 7 hair, 8 chest (necklace)
  const HAT = 0, SHIRT = 1, PANTS = 2, FEET = 3, FACE = 4, HAND = 5, BACK = 6, HAIR = 7, CHEST = 8, NO_FACE = 3774;
  const slots = body ? [HAT, SHIRT, PANTS, FEET, FACE, HAND, BACK, HAIR, CHEST] : [HAT, SHIRT, FACE, BACK, HAIR, CHEST];
  const wanted = slots.map((slot) => look.clothing[slot]).filter((id) => id > 0);
  const items = wanted.length
    ? await db.item.findMany({
        where: { itemId: { in: wanted } },
        select: { itemId: true, textureFile: true, textureX: true, textureY: true },
      })
    : [];
  const worn = (id: number): Worn | null => {
    /* No-Face's cell is only its inventory icon (a "?" box): the game's portrait keeps the face and draws nothing for it */
    if (id <= 0 || id === NO_FACE) return null;
    const parts = renderers[String(id)];
    if (parts) return { parts }; // @note an item with a renderer is drawn from its sprites, never from its icon cell
    const it = items.find((i) => i.itemId === id);
    return it && it.textureFile.startsWith("player_") ? { cell: it } : null;
  };
  /*
    A hand item keeps its cell even with a renderer: every renderer hand item
    is a long one whose own cell is the very sprite its renderer holds while
    standing ("equip"), unlike a mantle's icon cell.
  */
  const held = (id: number): Worn | null => {
    const it = id > 0 ? items.find((i) => i.itemId === id) : undefined;
    return it && /^player_(long)?handitem\d*\.rttex$/.test(it.textureFile) ? { cell: it } : worn(id);
  };

  return {
    skinColor: look.skinColor || DEFAULT_SKIN,
    hat: worn(look.clothing[HAT]),
    shirt: worn(look.clothing[SHIRT]),
    face: worn(look.clothing[FACE]),
    back: worn(look.clothing[BACK]),
    hair: worn(look.clothing[HAIR]),
    chest: worn(look.clothing[CHEST]),
    ...(body ? { pants: worn(look.clothing[PANTS]), feet: worn(look.clothing[FEET]), hand: held(look.clothing[HAND]) } : {}),
  };
}

/**
 * The player's in-game head portrait (PNG, 132 x 132) from what they wear in
 * the game database; null when it can't be drawn. Used by /api/avatar.
 */
export async function avatarPng(growId: string): Promise<Buffer | null> {
  const look = await lookOf(growId, false); // @note a database error still surfaces here, as before
  try {
    return await renderAvatar(look);
  } catch {
    return null;
  }
}

/**
 * The player's whole figure (PNG, 141 x 77: avatar.ts FIGURE), as the game shows them under a
 * world's picture (/worlds/<name>.png); null when it can't be drawn (the
 * game database or the textures are unreachable).
 */
export async function avatarBodyPng(growId: string): Promise<Buffer | null> {
  try {
    return await renderAvatarBody(await lookOf(growId, true));
  } catch {
    return null;
  }
}
