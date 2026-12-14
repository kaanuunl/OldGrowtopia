"use client";

import { useState } from "react";

/**
 * Configuration import box.
 *
 * A deep link that imports into the app with one tap, plus an option to copy
 * the address next to it. If the deep link does not work (when the app is not
 * installed the phone does nothing), copy is used to paste the address by hand.
 */
export function ConfigImport({
  appName,
  deepLink,
  configUrl,
  importLabel,
  copyLabel,
  copiedLabel,
  urlLabel,
}: {
  appName: string;
  deepLink: string | null;
  configUrl: string;
  importLabel: string;
  copyLabel: string;
  copiedLabel: string;
  urlLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(configUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-grass-400/25 bg-grass-400/8 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {deepLink && (
          <a href={deepLink} className="gt-btn gt-btn-sm">
            {importLabel.replace("{app}", appName)}
          </a>
        )}
        <button type="button" onClick={copy} className="gt-btn gt-btn-blue gt-btn-sm">
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>

      <p className="mt-3 gt-caption">
        {urlLabel}
      </p>
      <p className="mt-1 break-all font-mono text-xs text-grass-300">{configUrl}</p>
    </div>
  );
}
