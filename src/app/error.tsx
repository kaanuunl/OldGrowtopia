"use client";

import { useEffect } from "react";
import { CrashScreen } from "@/components/crash-screen";

/**
 * Boundary for unexpected errors raised inside a page.
 *
 * Without this file Next.js showed its own raw error screen: no styling, no
 * language, no way back. Now the user sees the site's own screen and can
 * retry with one click.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Also log to the browser console so it can be matched with the server log
    console.error(error);
  }, [error]);

  return <CrashScreen reset={reset} digest={error.digest} />;
}
