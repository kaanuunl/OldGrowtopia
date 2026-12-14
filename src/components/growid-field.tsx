"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { checkGrowIdAction } from "@/lib/actions";
import { Icon } from "@/components/icon";

type Status = { state: "idle" | "checking" | "free" | "taken"; message?: string };

export type GrowIdLabels = {
  label: string;
  placeholder: string;
  checking: string;
  available: string;
  taken: string;
  hint: string;
};

/**
 * As in the game: checks live while typing whether the GrowID is available.
 *
 * The texts come from OUTSIDE. The component runs on the client and cannot
 * reach the dictionary directly; if they were hard-coded, this field would
 * stay in Turkish while the register page switched to the chosen language.
 */
export function GrowIdField({ labels }: { labels: GrowIdLabels }) {
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<Status>({ state: "idle" });
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);

    const trimmed = value.trim();
    if (trimmed.length < 3) {
      setStatus({ state: "idle" });
      return;
    }

    setStatus({ state: "checking" });
    timer.current = setTimeout(() => {
      startTransition(async () => {
        const result = await checkGrowIdAction(trimmed);
        setStatus(
          result.available
            ? { state: "free", message: `${trimmed} - ${labels.available}` }
            : { state: "taken", message: result.reason ?? labels.taken },
        );
      });
    }, 450);

    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, labels.available, labels.taken]);

  const tone =
    status.state === "free"
      ? "text-grass-400"
      : status.state === "taken"
        ? "text-lava-400"
        : "text-ink-400";

  const borderTone =
    status.state === "free"
      ? "!border-grass-400/55"
      : status.state === "taken"
        ? "!border-lava-400/55"
        : "";

  return (
    <div>
      <label className="label" htmlFor="growId">
        {labels.label}
      </label>
      <div className="relative">
        <input
          id="growId"
          name="growId"
          required
          minLength={3}
          maxLength={18}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^A-Za-z0-9_]/g, ""))}
          className={`field pe-24 font-mono text-base tracking-wide ${borderTone}`}
          placeholder={labels.placeholder}
        />
        <span className={`absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold ${tone}`}>
          {status.state === "checking" && labels.checking}
          {status.state === "free" && (
            <>
              {labels.available} <Icon name="check" size={11} className="inline" />
            </>
          )}
          {status.state === "taken" && (
            <>
              {labels.taken} <Icon name="close" size={11} className="inline" />
            </>
          )}
        </span>
      </div>
      <p className={`mt-1.5 text-xs ${tone}`}>
        {status.message ?? labels.hint}
      </p>
    </div>
  );
}
