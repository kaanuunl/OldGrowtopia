"use client";
import { useState } from "react";
import { ItemIcon, type IconItem } from "@/components/item-icon";

export function PlayerInventory({ items, searchLabel, emptyLabel }: {
  items: (IconItem & { id: number; count: number })[]; searchLabel: string; emptyLabel: string;
}) {
  const [query, setQuery] = useState("");
  const key = query.trim().toLocaleLowerCase();
  const filtered = items.filter(item => item.name.toLocaleLowerCase().includes(key) || String(item.id).includes(key));
  return <div className="mt-4 space-y-3">
    <input type="search" className="field" value={query} onChange={e => setQuery(e.target.value)} placeholder={searchLabel} aria-label={searchLabel} />
    <p className="text-xs text-ink-400" aria-live="polite">{filtered.length} / {items.length}</p>
    {filtered.length ? <ul className="grid max-h-[32rem] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
      {filtered.map((item, index) => <li key={`${item.id}-${index}`} className="flex min-w-0 items-center gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
        <ItemIcon item={item} size="sm" /><div className="min-w-0 flex-1"><p className="break-words text-sm text-ink-100">{item.name}</p><p className="text-xs text-ink-500">#{item.id}</p></div><strong className="font-mono text-grass-400">×{item.count}</strong>
      </li>)}
    </ul> : <p className="text-sm text-ink-400">{emptyLabel}</p>}
  </div>;
}
