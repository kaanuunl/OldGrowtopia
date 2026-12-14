import Link from "next/link";
import { GtIcon } from "@/components/gt-icon";

/** A feature the reader's membership does not include, with the way to get it. */
export function PlanLocked({
  title,
  body,
  cta,
  compact = false,
}: {
  title: string;
  body: string;
  cta: string;
  compact?: boolean;
}) {
  return (
    <div className={`gt-panel text-center ${compact ? "p-5" : "mx-auto mt-6 max-w-xl p-8"}`}>
      {/* The game's own World Lock: a locked feature, in the game's words */}
      <GtIcon name="worldLock" size={compact ? "lg" : "xl"} className="mx-auto" />
      <h2 className={`mt-3 ${compact ? "gt-h2" : "gt-title text-xl"}`}>{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-300">{body}</p>
      <Link href="/panel/plan" className={`gt-btn mt-5 inline-flex ${compact ? "gt-btn-sm" : ""}`}>
        {cta}
      </Link>
    </div>
  );
}
