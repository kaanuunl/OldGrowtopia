"use client";

import { useMemo, useState } from "react";
import { COINS, NETWORKS, validAddress, type CoinId, type NetworkId } from "@/lib/crypto-config";
import type { CryptoLabels } from "@/i18n/crypto";

/**
 * Coin -> network -> address, with the real logos. For a withdrawal the player types their own
 * address (checked against the network's format as they type); for a top-up the founder's address
 * of the chosen pair is shown with a copy button. The form gets `coin` and `network` (and the
 * withdrawal `address`).
 */
export function CryptoPicker({
  mode, methods, labels, initial,
}: {
  mode: "withdraw" | "deposit";
  /** The open pairs; for a top-up with the founder's address. */
  methods: { coin: CoinId; network: NetworkId; address?: string }[];
  labels: CryptoLabels;
  initial?: { coin?: string | null; network?: string | null; address?: string | null };
}) {
  const coins = useMemo(() => COINS.filter((c) => methods.some((m) => m.coin === c.id)), [methods]);
  const start = methods.find((m) => m.coin === initial?.coin && m.network === initial?.network) ?? methods[0];
  const [coin, setCoin] = useState<CoinId | undefined>(start?.coin);
  const nets = methods.filter((m) => m.coin === coin);
  const [network, setNetwork] = useState<NetworkId | undefined>(start?.network);
  const current = nets.find((m) => m.network === network) ?? nets[0];
  const [address, setAddress] = useState(initial?.address ?? "");
  const [copied, setCopied] = useState(false);

  if (!methods.length) return <p className="text-sm text-ink-500">{labels.none}</p>;

  const pickCoin = (c: CoinId) => {
    setCoin(c);
    const first = methods.find((m) => m.coin === c);
    setNetwork(first?.network);
    setCopied(false);
  };
  const ok = current && address.trim() ? validAddress(current.network, address) : null;

  return (
    <div className="space-y-3">
      <input type="hidden" name="coin" value={current?.coin ?? ""} />
      <input type="hidden" name="network" value={current?.network ?? ""} />

      <div>
        <span className="label">{labels.coin}</span>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {coins.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={coin === c.id}
              onClick={() => pickCoin(c.id)}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-bold transition ${coin === c.id ? "border-gold-400 bg-gold-400/10 text-ink-100" : "border-[color:var(--color-line)] bg-night-900 text-ink-300 hover:border-gold-400/50"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.icon} alt="" width={20} height={20} className="shrink-0" />
              {c.id}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="label">{labels.network}</span>
        <div className="flex flex-wrap gap-1.5">
          {nets.map((m) => (
            <button
              key={m.network}
              type="button"
              aria-pressed={current?.network === m.network}
              onClick={() => { setNetwork(m.network); setCopied(false); }}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${current?.network === m.network ? "border-grass-400 bg-grass-400/12 text-ink-100" : "border-[color:var(--color-line)] bg-night-900 text-ink-300 hover:border-grass-400/50"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={NETWORKS[m.network].icon} alt="" width={16} height={16} className="shrink-0" />
              {NETWORKS[m.network].name}
            </button>
          ))}
        </div>
      </div>

      {mode === "withdraw" ? (
        <div>
          <label className="label" htmlFor="crypto-address">{labels.address}</label>
          <input
            id="crypto-address"
            name="address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
            maxLength={120}
            spellCheck={false}
            autoComplete="off"
            className={`field font-mono text-xs ${ok === false ? "border-lava-400/70" : ok ? "border-grass-400/60" : ""}`}
            placeholder={current ? `${NETWORKS[current.network].short} …` : ""}
          />
          {ok !== null && <p className={`mt-1 text-[11px] ${ok ? "text-grass-300" : "text-lava-300"}`}>{ok ? labels.addressOk : labels.addressBad}</p>}
        </div>
      ) : current?.address ? (
        <div className="rounded-xl border border-gold-400/30 bg-gold-400/6 p-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-gold-300">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={COINS.find((c) => c.id === current.coin)!.icon} alt="" width={16} height={16} />
            {labels.sendTo}: {current.coin} · {NETWORKS[current.network].name}
          </p>
          <div className="flex items-stretch gap-1.5">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-night-900 px-2.5 py-2 font-mono text-xs text-ink-100">{current.address}</code>
            <button
              type="button"
              className="btn btn-ghost btn-sm shrink-0"
              onClick={() => { void navigator.clipboard?.writeText(current.address!).then(() => setCopied(true)).catch(() => undefined); }}
            >
              {copied ? labels.copied : labels.copy}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-gold-400">{labels.wrongNetwork}</p>
        </div>
      ) : null}
    </div>
  );
}
