"use client";

import { useEffect } from "react";

/**
 * Discourages casual inspection of the site: no context menu outside form
 * fields, and the usual shortcuts for the developer tools (F12, Ctrl/Cmd+Shift+I/J/C/K,
 * Cmd+Option+I/J/C), view-source (Ctrl/Cmd+U, Cmd+Option+U) and save-page
 * (Ctrl/Cmd+S) do nothing.
 *
 * A deterrent only: browser menus, a disabled script or curl still show the page.
 * The protections that matter are on the server. Typing, copy and paste keep working.
 * Letters are matched by `code`, not `key`: on macOS Option changes the key (⌥I is "ˆ").
 */
export function DevtoolsGuard() {
  useEffect(() => {
    const editable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");

    const onContextMenu = (e: MouseEvent) => {
      if (!editable(e.target)) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const blocked =
        e.key === "F12" ||
        (mod && e.shiftKey && ["KeyI", "KeyJ", "KeyC", "KeyK"].includes(e.code)) ||
        (e.metaKey && e.altKey && ["KeyI", "KeyJ", "KeyC", "KeyU"].includes(e.code)) ||
        (mod && !e.shiftKey && !e.altKey && ["KeyU", "KeyS"].includes(e.code));
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return null;
}
