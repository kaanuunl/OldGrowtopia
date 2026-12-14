"use client";

import { useMemo, useState } from "react";
import { ItemIcon } from "@/components/item-icon";
import type { CensusLabels } from "@/i18n/census";

export type CensusRow = {
  id: number;
  name: string;
  image: string | null;
  color: string | null;
  glyph: string | null;
  backpacks: number;
  floors: number;
  holders: number;
};

type SortKey = "total" | "backpacks" | "floors" | "holders";
const SHOWN = 200;

/**
 * The census's item list: searchable by name or ID, sortable by any column. Only the first
 * SHOWN rows are drawn (a server can hold thousands of different items); the search reaches
 * all of them. The search and the sort survive the page's live refresh (client state).
 */
export function CensusTable({ rows, locale, labels }: { rows: CensusRow[]; locale: string; labels: CensusLabels }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("total");

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const id = /^\d+$/.test(needle) ? Number(needle) : null;
    const value = (r: CensusRow) => (sort === "total" ? r.backpacks + r.floors : r[sort]);
    return rows
      .filter((r) => !needle || r.id === id || r.name.toLowerCase().includes(needle))
      .sort((a, b) => value(b) - value(a) || a.id - b.id);
  }, [rows, q, sort]);

  const n = (v: number) => v.toLocaleString(locale);
  const head = (key: SortKey, label: string) => (
    <th className="py-1.5 text-right">
      <button
        type="button"
        onClick={() => setSort(key)}
        aria-pressed={sort === key}
        className={`font-semibold ${sort === key ? "text-grass-400" : "text-ink-400 hover:text-ink-100"}`}
      >
        {label}
        {sort === key ? " ▾" : ""}
      </button>
    </th>
  );

  return (
    <div className="mt-3">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={labels.search}
        aria-label={labels.search}
        className="field w-full text-sm sm:max-w-xs"
      />
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-400">{labels.none}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="py-1.5 text-ink-400">{labels.colItem}</th>
                {head("backpacks", labels.colBackpacks)}
                {head("floors", labels.colFloors)}
                {head("total", labels.colTotal)}
                {head("holders", labels.colHolders)}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {list.slice(0, SHOWN).map((r) => (
                <tr key={r.id}>
                  <td className="py-1.5">
                    <span className="flex items-center gap-2">
                      <ItemIcon item={r} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-ink-100">{r.name}</span>
                        <span className="block text-[11px] text-ink-500">ID {r.id}</span>
                      </span>
                    </span>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{n(r.backpacks)}</td>
                  <td className="py-1.5 text-right tabular-nums">{n(r.floors)}</td>
                  <td className="py-1.5 text-right font-bold tabular-nums">{n(r.backpacks + r.floors)}</td>
                  <td className="py-1.5 text-right tabular-nums">{n(r.holders)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length > SHOWN && (
            <p className="mt-2 text-xs text-ink-500">{labels.more.replace("{shown}", n(SHOWN)).replace("{total}", n(list.length))}</p>
          )}
        </div>
      )}
    </div>
  );
}
