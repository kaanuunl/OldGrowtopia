"use client";

import { useState } from "react";

/** − amount + for a form: how many of a pack go into the cart at once. */
export function QtyField({ name = "amount", max = 99, label, compact = false }: { name?: string; max?: number; label: string; compact?: boolean }) {
  const [n, setN] = useState(1);
  const set = (v: number) => setN(Math.max(1, Math.min(max, Math.floor(v) || 1)));
  return (
    <div className={`flex min-w-0 flex-1 items-stretch ${compact ? "gap-1" : "gap-1.5"}`} aria-label={label}>
      <button type="button" className={`btn btn-ghost btn-sm px-0 text-base ${compact ? "h-8 w-7" : "w-9"}`} aria-label="−" onClick={() => set(n - 1)} disabled={n <= 1}>−</button>
      <input
        name={name}
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={n}
        onChange={(e) => set(Number(e.target.value))}
        aria-label={label}
        className={`field min-w-0 flex-1 text-center font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none ${compact ? "h-8 px-1 py-0 text-sm" : ""}`}
      />
      <button type="button" className={`btn btn-ghost btn-sm px-0 text-base ${compact ? "h-8 w-7" : "w-9"}`} aria-label="+" onClick={() => set(n + 1)} disabled={n >= max}>+</button>
    </div>
  );
}
