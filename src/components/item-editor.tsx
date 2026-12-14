"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form";
import { createItemAction, updateItemAction } from "@/lib/item-admin-actions";
import { ITEM_CATEGORIES } from "@/lib/item-admin";
import type { ItemAdminLabels } from "@/i18n/item-admin";

/**
 * The OldPricer item editor (staff): the item page's "Edit item" card, and the "Add an item"
 * page when there is no `item`. The picture is kept, taken from the game by item ID, or uploaded.
 */
export function ItemEditor({
  item,
  labels: l,
  categoryLabels,
}: {
  item?: { id: number; name: string; category: string; rarity: number; description: string; itemId: number | null };
  labels: ItemAdminLabels;
  categoryLabels: Record<string, string>;
}) {
  const [mode, setMode] = useState<"keep" | "game" | "upload">(item ? "keep" : "game");
  const [spriteId, setSpriteId] = useState(item?.itemId != null ? String(item.itemId) : "");
  const preview = mode === "game" && /^\d{1,5}$/.test(spriteId) ? `/items/id/${spriteId}.png` : null;

  return (
    <ActionForm action={item ? updateItemAction : createItemAction} submitLabel={item ? l.save : l.create} pendingLabel={l.saving} className="space-y-3">
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {l.name}
          <input name="name" required maxLength={60} defaultValue={item?.name ?? ""} className="field mt-1" />
        </label>
        <label className="text-sm">
          {l.category}
          <select name="category" defaultValue={item?.category ?? "Block"} className="field mt-1">
            {ITEM_CATEGORIES.map((c) => (
              <option key={c} value={c}>{categoryLabels[c] ?? c}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {l.rarity}
          <input name="rarity" type="number" min={0} max={999} required defaultValue={item?.rarity ?? 1} className="field mt-1 font-mono" />
        </label>
        {!item && (
          <label className="text-sm">
            {l.gameId}
            <input name="itemId" inputMode="numeric" pattern="\d{1,5}" className="field mt-1 font-mono" />
          </label>
        )}
      </div>
      <label className="block text-sm">
        {l.description}
        <textarea name="description" maxLength={500} rows={3} defaultValue={item?.description ?? ""} className="field mt-1" />
      </label>

      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1">{l.picture}</legend>
        <input type="hidden" name="imageMode" value={mode} />
        {(item ? (["keep", "game", "upload"] as const) : (["game", "upload"] as const)).map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="imageModeChoice" checked={mode === m} onChange={() => setMode(m)} />
            {m === "keep" ? l.keep : m === "game" ? l.fromGame : l.upload}
          </label>
        ))}
        {mode === "game" && (
          <div className="flex items-center gap-3 ps-6">
            <label className="text-sm">
              {l.spriteId}
              <input name="gameId" inputMode="numeric" required value={spriteId} onChange={(e) => setSpriteId(e.target.value.replace(/\D/g, "").slice(0, 5))} className="field mt-1 w-28 font-mono" />
            </label>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview && <img src={preview} alt="" width={40} height={40} className="mt-5 rounded bg-black/30 p-1 [image-rendering:pixelated]" />}
          </div>
        )}
        {mode === "upload" && (
          <div className="ps-6">
            <input name="file" type="file" required accept="image/png,image/gif,image/webp,image/jpeg" className="text-sm" />
          </div>
        )}
      </fieldset>
    </ActionForm>
  );
}
