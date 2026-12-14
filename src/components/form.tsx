"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { createRoot } from "react-dom/client";
import type { FormState } from "@/lib/actions";

let dismissPurchase: (() => void) | undefined;

/** Keep feedback alive when a successful checkout removes its form during refresh. */
function animatePurchase(icon: React.ReactNode, kind: "purchase" | "cart") {
  dismissPurchase?.();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const container = document.createElement("div");
  container.className = "purchase-feedback";
  container.dataset.kind = kind;
  container.setAttribute("aria-hidden", "true");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(
    <>
      <span className="purchase-success">{icon}</span>
      <svg className="purchase-bag" viewBox="0 0 48 48" fill="none">
        <path d="M10 18h28l3 24H7l3-24Z" fill="currentColor" fillOpacity=".12" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M17 19v-7a7 7 0 0 1 14 0v7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="m18 30 4 4 8-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </>,
  );
  const dismiss = () => {
    window.clearTimeout(timer);
    root.unmount();
    container.remove();
    if (dismissPurchase === dismiss) dismissPurchase = undefined;
  };
  const timer = window.setTimeout(dismiss, 1400);
  dismissPurchase = dismiss;
}

export function SubmitButton({
  children,
  className = "btn btn-primary",
  pendingLabel,
}: {
  children: React.ReactNode;
  className?: string;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (
        <>
          <Spinner />
          {pendingLabel ?? "Please wait..."}
        </>
      ) : (
        children
      )}
    </button>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 animate-spin" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Alert({ kind, children }: { kind: "error" | "ok"; children: React.ReactNode }) {
  const styles =
    kind === "error"
      ? "border-lava-400/30 bg-lava-400/10 text-[#ffb0a5]"
      : "border-grass-400/30 bg-grass-400/10 text-grass-300";
  return (
    <div className={`rounded-lg border px-3.5 py-2.5 text-sm ${styles}`} role="status">
      {children}
    </div>
  );
}

export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel,
  className = "space-y-4",
  submitClassName = "btn btn-primary w-full",
  resetOnSuccess = false,
  successAnimation,
  successAnimationKind = "purchase",
}: {
  action: (prev: FormState, data: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
  className?: string;
  submitClassName?: string;
  resetOnSuccess?: boolean;
  successAnimation?: React.ReactNode;
  successAnimationKind?: "purchase" | "cart";
}) {
  const [state, formAction] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    // An action response is the event: identical successful messages still replay
    // once, while validation errors, rerenders and live refreshes never trigger it.
    if (result?.ok && !result.error && successAnimation) {
      animatePurchase(successAnimation, successAnimationKind);
    }
    return result;
  }, {} as FormState);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {state?.error && <Alert kind="error">{state.error}</Alert>}
      {state?.ok && !state.error && <Alert kind="ok">{state.ok}</Alert>}
      {submitLabel && (
        <SubmitButton className={submitClassName} pendingLabel={pendingLabel}>
          {submitLabel}
        </SubmitButton>
      )}
    </form>
  );
}

export function ConfirmButton({
  message,
  children,
  className = "btn btn-danger btn-sm",
}: {
  message: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={className}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {pending ? "..." : children}
    </button>
  );
}
