import { Icon, type IconName } from "@/components/icon";

/**
 * Request status line.
 *
 * For requests AWAITING APPROVAL such as purchases and withdrawals, "what is
 * happening right now" is written directly under the button. Before, this
 * information either did not exist or sat in a separate box elsewhere on the
 * page; after pressing the button the user could not see the state of their request.
 *
 * There are three states and all three appear in the same place:
 *   PENDING  - awaiting approval (yellow)
 *   APPROVED - completed (mint)
 *   REJECTED - rejected (red)
 */

export type RequestState = "PENDING" | "APPROVED" | "REJECTED" | "PAID";

const STYLE: Record<RequestState, { className: string; icon: IconName; spin?: boolean }> = {
  PENDING: { className: "text-gold-400", icon: "clock" },
  APPROVED: { className: "text-grass-400", icon: "check" },
  PAID: { className: "text-grass-400", icon: "check" },
  REJECTED: { className: "text-lava-400", icon: "close" },
};

export function RequestStatus({
  state,
  label,
  detail,
  className = "",
}: {
  state: RequestState;
  /** Status text - like "Awaiting approval". */
  label: string;
  /** Next to it in small type: amount, date, rejection reason. */
  detail?: string;
  className?: string;
}) {
  const style = STYLE[state] ?? STYLE.PENDING;

  return (
    <p
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] ${className}`}
      role="status"
    >
      <span className={`inline-flex items-center gap-1.5 font-semibold ${style.className}`}>
        {state === "PENDING" ? (
          // For a pending request the dot blinks: it means "still in progress"
          <i className="live-dot live-dot-pulse" style={{ background: "currentColor" }} />
        ) : (
          <Icon name={style.icon} size={13} />
        )}
        {label}
      </span>
      {detail && <span className="text-ink-500">{detail}</span>}
    </p>
  );
}
