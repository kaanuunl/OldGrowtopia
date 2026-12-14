"use client";

import { useState } from "react";

/**
 * Copyable code/settings block.
 *
 * For the hosts lines and app settings in the connection guide.
 */
export function CodeBlock({
  code,
  caption,
  copyLabel = "Copy",
  copiedLabel = "Copied",
}: {
  code: string;
  caption?: string;
  copyLabel?: string;
  copiedLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="gt-well mt-3 overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-white/8 px-3 py-1.5">
        <span className="truncate gt-caption">
          {caption ?? " "}
        </span>
        <button
          type="button"
          onClick={copy}
          className={`shrink-0 rounded px-2 py-1 text-[11px] font-bold transition ${
            copied ? "text-grass-400" : "text-ink-400 hover:text-ink-100"
          }`}
        >
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 text-xs leading-relaxed text-ink-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}
