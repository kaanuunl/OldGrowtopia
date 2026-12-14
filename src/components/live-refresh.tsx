"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Keeps pages that show game data LIVE.
 *
 * While the tab is visible it re-fetches the server components every `everyMs`
 * (router.refresh): the backpack, lock balance, profile picture, titles and
 * the friend/guild lists that change in the game become visible without
 * refreshing the page. It stops while the tab is in the background and
 * refreshes immediately when it comes to the front. Client state (an open
 * window, typed text) is preserved.
 *
 * A page can pause it with `data-live-hold` on <html> (the chance games set it
 * while a round animates, so the side panel does not show the result early).
 */
const held = () => document.documentElement.hasAttribute("data-live-hold");

export function LiveRefresh({ everyMs = 10_000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      timer = setInterval(() => {
        if (document.visibilityState === "visible" && !held()) router.refresh();
      }, everyMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (!held()) router.refresh();
        start();
      } else stop();
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router, everyMs]);
  return null;
}
