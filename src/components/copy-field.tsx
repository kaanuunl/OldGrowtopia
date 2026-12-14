"use client";

import { useState } from "react";

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="card flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="gt-caption">{label}</p>
        <p className="truncate font-mono text-sm font-semibold text-grass-300">{value}</p>
      </div>
      <button type="button" onClick={copy} className="gt-btn gt-btn-blue gt-btn-sm">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
