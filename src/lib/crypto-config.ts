/**
 * The crypto coins and networks OldToken top-ups and withdrawals can use.
 *
 * The site is NOT connected to any network: the founder sends and checks payments by hand.
 * This list only lets the player pick the right coin and network (each with its real logo,
 * public/crypto, from the CC0 `cryptocurrency-icons` set) and catches addresses that cannot
 * belong to the chosen network before a payment goes to the wrong chain.
 *
 * Which coin/network pairs are open for top-ups and for withdrawals, and the founder's own
 * receiving address for each, are settings (src/lib/crypto-settings.ts, the payments page).
 */

export type NetworkId = "TRC20" | "ERC20" | "BEP20" | "POLYGON" | "SOLANA" | "BITCOIN" | "LITECOIN" | "DOGECOIN";
export type CoinId = "USDT" | "USDC" | "BTC" | "ETH" | "LTC" | "TRX" | "SOL" | "BNB" | "DOGE";

const EVM = /^0x[a-fA-F0-9]{40}$/;

export const NETWORKS: Record<NetworkId, { name: string; short: string; icon: string; address: RegExp }> = {
  TRC20: { name: "TRON (TRC20)", short: "TRC20", icon: "/crypto/trx.svg", address: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  ERC20: { name: "Ethereum (ERC20)", short: "ERC20", icon: "/crypto/eth.svg", address: EVM },
  BEP20: { name: "BNB Smart Chain (BEP20)", short: "BEP20", icon: "/crypto/bnb.svg", address: EVM },
  POLYGON: { name: "Polygon", short: "Polygon", icon: "/crypto/matic.svg", address: EVM },
  SOLANA: { name: "Solana", short: "Solana", icon: "/crypto/sol.svg", address: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ },
  BITCOIN: { name: "Bitcoin", short: "Bitcoin", icon: "/crypto/btc.svg", address: /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/ },
  LITECOIN: { name: "Litecoin", short: "Litecoin", icon: "/crypto/ltc.svg", address: /^(ltc1[a-z0-9]{25,62}|[LM3][a-km-zA-HJ-NP-Z1-9]{26,33})$/ },
  DOGECOIN: { name: "Dogecoin", short: "Dogecoin", icon: "/crypto/doge.svg", address: /^D[5-9A-HJ-NP-U][1-9A-HJ-NP-Za-km-z]{32}$/ },
};

export const COINS: { id: CoinId; name: string; icon: string; networks: NetworkId[] }[] = [
  { id: "USDT", name: "Tether", icon: "/crypto/usdt.svg", networks: ["TRC20", "BEP20", "ERC20", "POLYGON", "SOLANA"] },
  { id: "USDC", name: "USD Coin", icon: "/crypto/usdc.svg", networks: ["BEP20", "ERC20", "POLYGON", "SOLANA"] },
  { id: "BTC", name: "Bitcoin", icon: "/crypto/btc.svg", networks: ["BITCOIN", "BEP20"] },
  { id: "ETH", name: "Ethereum", icon: "/crypto/eth.svg", networks: ["ERC20", "BEP20"] },
  { id: "LTC", name: "Litecoin", icon: "/crypto/ltc.svg", networks: ["LITECOIN"] },
  { id: "TRX", name: "TRON", icon: "/crypto/trx.svg", networks: ["TRC20"] },
  { id: "SOL", name: "Solana", icon: "/crypto/sol.svg", networks: ["SOLANA"] },
  { id: "BNB", name: "BNB", icon: "/crypto/bnb.svg", networks: ["BEP20"] },
  { id: "DOGE", name: "Dogecoin", icon: "/crypto/doge.svg", networks: ["DOGECOIN"] },
];

/** One coin on one network: open for top-ups (with the founder's address) and/or withdrawals. */
export type CryptoMethod = { coin: CoinId; network: NetworkId; address: string; deposit: boolean; withdraw: boolean };

export const methodKey = (coin: string, network: string) => `${coin}:${network}`;

export function isCoin(v: unknown): v is CoinId {
  return COINS.some((c) => c.id === v);
}
export function isNetwork(v: unknown): v is NetworkId {
  return typeof v === "string" && v in NETWORKS;
}
/** The pair exists in the list above. */
export function pairOk(coin: unknown, network: unknown): boolean {
  return isCoin(coin) && isNetwork(network) && COINS.find((c) => c.id === coin)!.networks.includes(network);
}

/** Could this address belong to the network (format only - nothing is looked up). */
export function validAddress(network: NetworkId, address: string): boolean {
  return NETWORKS[network].address.test(address.trim());
}

/** "USDT · TRON (TRC20)" - how a method is written in records and lists. */
export function methodLabel(coin: string, network: string): string {
  const n = isNetwork(network) ? NETWORKS[network].name : network;
  return `${coin} · ${n}`;
}

/** Every pair, all closed and without an address (the starting point of the founder's list). */
export function allMethods(): CryptoMethod[] {
  return COINS.flatMap((c) => c.networks.map((network) => ({ coin: c.id, network, address: "", deposit: false, withdraw: false })));
}
