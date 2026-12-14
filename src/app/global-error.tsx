"use client";

import { CrashScreen } from "@/components/crash-screen";
import "./globals.css";

/**
 * Last-resort boundary used when the root layout itself crashes.
 *
 * This component has to write the <html> and <body> tags itself: the root
 * layout is not running, so there is no frame. The language cannot be read
 * either, so English, the system language, is used.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <CrashScreen reset={reset} digest={error.digest} />
      </body>
    </html>
  );
}
