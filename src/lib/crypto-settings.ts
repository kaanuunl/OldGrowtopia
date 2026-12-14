import "server-only";
import { db } from "@/lib/db";
import { SETTING_RECEIVE_ADDRESS, SETTING_RECEIVE_NETWORK } from "@/lib/payout-config";
import {
  allMethods, isCoin, isNetwork, methodKey, pairOk, validAddress, type CoinId, type CryptoMethod, type NetworkId,
} from "@/lib/crypto-config";

/**
 * The founder's crypto list (AppSetting "crypto.methods", JSON): for every coin/network pair,
 * open for top-ups (with the founder's receiving address) and/or for withdrawals.
 *
 * Before the list existed there was one address and a free-text network name; until the founder
 * saves the list, that address is placed on the pair it fits (by the network name or the address
 * format) and the usual withdrawal networks are open.
 */
const KEY = "crypto.methods";
const DEFAULT_WITHDRAW = ["USDT:TRC20", "USDT:BEP20", "USDT:ERC20", "BTC:BITCOIN", "ETH:ERC20", "LTC:LITECOIN", "TRX:TRC20", "SOL:SOLANA"];

function fromOldSetting(address: string, network: string): CryptoMethod[] {
  const list = allMethods().map((m) => ({ ...m, withdraw: DEFAULT_WITHDRAW.includes(methodKey(m.coin, m.network)) }));
  const a = address.trim(), n = network.toUpperCase();
  if (!a) return list;
  const guess = (): [CoinId, NetworkId] | null => {
    if (n.includes("BTC") || n.includes("BITCOIN")) return ["BTC", "BITCOIN"];
    if (n.includes("LTC") || n.includes("LITE")) return ["LTC", "LITECOIN"];
    if (n.includes("DOGE")) return ["DOGE", "DOGECOIN"];
    if (n.includes("SOL")) return ["USDT", "SOLANA"];
    if (n.includes("BEP") || n.includes("BSC") || n.includes("BNB")) return ["USDT", "BEP20"];
    if (n.includes("ERC") || n.includes("ETH")) return ["USDT", "ERC20"];
    if (n.includes("POLY") || n.includes("MATIC")) return ["USDT", "POLYGON"];
    if (n.includes("TRC") || n.includes("TRON") || n.includes("TRX")) return ["USDT", "TRC20"];
    for (const [coin, net] of [["USDT", "TRC20"], ["BTC", "BITCOIN"], ["LTC", "LITECOIN"], ["DOGE", "DOGECOIN"], ["USDT", "BEP20"], ["USDT", "SOLANA"]] as [CoinId, NetworkId][])
      if (validAddress(net, a)) return [coin, net];
    return null;
  };
  const g = guess();
  if (!g) return list;
  return list.map((m) => (m.coin === g[0] && m.network === g[1] ? { ...m, address: a, deposit: true } : m));
}

function parse(raw: string | null): CryptoMethod[] | null {
  if (!raw) return null;
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return null;
    const saved = new Map<string, CryptoMethod>();
    for (const r of list as Record<string, unknown>[]) {
      if (!r || !isCoin(r.coin) || !isNetwork(r.network) || !pairOk(r.coin, r.network)) continue;
      const address = typeof r.address === "string" ? r.address.trim().slice(0, 120) : "";
      saved.set(methodKey(r.coin, r.network), {
        coin: r.coin, network: r.network, address,
        deposit: r.deposit === true && !!address && validAddress(r.network, address),
        withdraw: r.withdraw === true,
      });
    }
    // Pairs added to the list later appear closed
    return allMethods().map((m) => saved.get(methodKey(m.coin, m.network)) ?? m);
  } catch {
    return null;
  }
}

export async function getCryptoMethods(): Promise<CryptoMethod[]> {
  const rows = await db.appSetting.findMany({ where: { key: { in: [KEY, SETTING_RECEIVE_ADDRESS, SETTING_RECEIVE_NETWORK] } } }).catch(() => []);
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
  return parse(get(KEY)) ?? fromOldSetting(get(SETTING_RECEIVE_ADDRESS) ?? "", get(SETTING_RECEIVE_NETWORK) ?? "");
}

export async function saveCryptoMethods(list: CryptoMethod[]): Promise<void> {
  const value = JSON.stringify(list);
  await db.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  // The first open top-up pair also stays in the old single-address settings (older readers, receipts)
  const first = list.find((m) => m.deposit);
  for (const [key, v] of [[SETTING_RECEIVE_ADDRESS, first?.address ?? ""], [SETTING_RECEIVE_NETWORK, first ? `${first.coin} ${first.network}` : ""]] as const)
    await db.appSetting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
}
