"use client";

import { useEffect, useState } from "react";

/**
 * The in-game profile picture, kept in step with the game.
 *
 * The page renders with the look's version in the address; while the tab is
 * visible the version is polled, and when the clothing or skin changes in the
 * game the new picture replaces the old one without a reload.
 */
export function LiveAvatar({
  growId,
  version,
  className,
  size,
}: {
  growId: string;
  version: string;
  className?: string;
  size: number;
}) {
  const [v, setV] = useState(version);
  /* A newer version from the page's own refresh wins too */
  useEffect(() => setV(version), [version]);
  const base = `/api/avatar/${encodeURIComponent(growId)}`;

  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`${base}?meta=1`, { cache: "no-store" });
        if (!res.ok) return;
        const next = ((await res.json()) as { v?: string }).v;
        if (!stopped && next) setV(next);
      } catch {
        // offline for a moment: the next poll tries again
      }
    };
    /* The game writes the player's record every 2 seconds; polling every 3 keeps the picture within a few seconds of the game */
    const timer = window.setInterval(poll, 3000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [base]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={v ? `${base}?v=${v}` : base}
      alt=""
      width={size}
      height={size}
      className={className}
      style={{ imageRendering: "pixelated" }}
    />
  );
}
