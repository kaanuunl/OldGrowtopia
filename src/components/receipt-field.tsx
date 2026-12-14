"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { RECEIPT_ACCEPT, RECEIPT_MAX_BYTES, humanSize } from "@/lib/receipt";

export type ReceiptLabels = {
  label: string;
  hint: string;
  choose: string;
  replace: string;
  remove: string;
  tooBig: string;
  wrongType: string;
};

/**
 * Payment image picker.
 *
 * Shows a PREVIEW the moment a file is chosen. The preview is not just
 * decoration: users pick the wrong screenshot and submit it, and the founder
 * only saw and rejected it minutes later. Sending an image they have
 * verified with their own eyes ends this kind of rejection.
 *
 * The preview is produced locally with `URL.createObjectURL` - the file is
 * not uploaded anywhere before being submitted.
 */
export function ReceiptField({
  name = "receipt",
  required = true,
  labels,
}: {
  name?: string;
  required?: boolean;
  labels: ReceiptLabels;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function clear() {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setMeta(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setMeta(null);
    setError(null);

    if (!file) return;

    if (file.size > RECEIPT_MAX_BYTES) {
      setError(labels.tooBig);
      event.target.value = "";
      return;
    }

    if (!RECEIPT_ACCEPT.split(",").includes(file.type)) {
      setError(labels.wrongType);
      event.target.value = "";
      return;
    }

    setPreview(URL.createObjectURL(file));
    setMeta({ name: file.name, size: file.size });
  }

  return (
    <div>
      <span className="label">
        {labels.label}
        {required && <span className="ml-1 text-lava-400">*</span>}
      </span>

      <input
        ref={inputRef}
        type="file"
        name={name}
        accept={RECEIPT_ACCEPT}
        required={required}
        onChange={onPick}
        className="sr-only"
        id={`${name}-input`}
      />

      {preview ? (
        <div className="rounded-xl border border-[color:var(--color-line)] bg-night-900 p-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt=""
            className="max-h-56 w-full rounded-lg object-contain"
          />
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-mono text-[11px] text-ink-400">
              {meta?.name} · {meta ? humanSize(meta.size) : ""}
            </span>
            <span className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="btn btn-ghost btn-sm"
              >
                <Icon name="refresh" size={12} />
                {labels.replace}
              </button>
              <button type="button" onClick={clear} className="btn btn-danger btn-sm">
                <Icon name="trash" size={12} />
                {labels.remove}
              </button>
            </span>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-[color:var(--color-line)] bg-night-900 px-4 py-7 text-center transition hover:border-grass-400/40"
        >
          <Icon name="upload" size={24} className="text-ink-500" />
          <span className="text-sm font-semibold text-ink-200">{labels.choose}</span>
          <span className="text-[11px] text-ink-500">
            PNG · JPEG · WEBP · {humanSize(RECEIPT_MAX_BYTES)}
          </span>
        </button>
      )}

      {error ? (
        <p className="mt-1.5 text-[11px] text-lava-400">{error}</p>
      ) : (
        <p className="mt-1.5 text-[11px] text-ink-500">{labels.hint}</p>
      )}
    </div>
  );
}
