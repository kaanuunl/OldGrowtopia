import { geoLookup, geoInfo, flagEmoji, GEO_ATTRIBUTION_URL } from "@/lib/geo/geoip.mjs";
import { explainSecurityEvent } from "@/lib/security-explain";
import { withoutNetworkSuffix, type SecurityNetwork } from "@/lib/security-network";

/** Server-rendered only. Callers supply already role-projected records, never a browser lookup API. */
export function SecurityEventContext({ event, locale = "en" }: {
  event: { kind: string; detail: string; source?: string; actor?: string; growid?: string; network?: SecurityNetwork | null };
  locale?: string;
}) {
  const tr = locale === "tr", detail = withoutNetworkSuffix(event.detail);
  const names = new Intl.DisplayNames([tr ? "tr" : "en"], { type: "region" });
  const network = event.network;
  return <div className="mt-2 space-y-2 text-sm">
    <p className="break-words text-ink-200">{explainSecurityEvent({ ...event, detail }, locale)}</p>
    {network ? <div className="rounded-lg border border-white/10 px-3 py-2 text-xs text-ink-300">
      {network.addresses.length ? <ul className="space-y-2">{network.addresses.map((ip) => {
        const geo = geoLookup(ip);
        const country = geo?.country ? `${flagEmoji(geo.country)} ${names.of(geo.country) ?? geo.country} (${geo.country})` : tr ? "Ülke bilinmiyor" : "Country unknown";
        const place = [...new Set([geo?.city, geo?.region].filter(Boolean))].join(", ");
        return <li key={ip} className="break-words">
          <span className="font-mono font-semibold">{ip}</span><span className="ml-2">{geo?.private ? tr ? "Yerel / özel ağ" : "Local / private network" : country}</span>
          {place ? <p className="mt-1">{tr ? "Yaklaşık konum" : "Approximate location"}: {place}</p> : null}
          {geo?.asn || geo?.org ? <p className="mt-1">{tr ? "Ağ kuruluşu" : "Network organization"}: {[geo.asn, geo.org].filter(Boolean).join(" · ")}</p> : null}
        </li>;
      })}</ul> : <p>{tr ? "Bu olayda kaynak IP kaydedilmemiş." : "No source IP was recorded for this event."}</p>}
      {network.provenance === "legacy-detail" && network.addresses.length ? <p className="mt-2 text-ink-400">{tr ? "Adresler eski olay açıklamasından alınmıştır; her adres olayın kaynağı olmayabilir." : "Addresses are from the historical event detail; not every address necessarily identifies its source."}</p> : null}
      {network.clientMac ? <p className="mt-2">MAC: <span className="font-mono">{network.clientMac}</span> — {tr ? "oyun istemcisinin beyanı; doğrulanmış cihaz kimliği değildir" : "reported by the game client; not a verified device identity"}.</p>
        : <p className="mt-2 text-ink-400">{tr ? "MAC kaydedilmemiştir; internet üzerinden uzak cihazın MAC adresi görülemez." : "No MAC was recorded; a remote device's MAC is not visible over the internet."}</p>}
    </div> : null}
    <details className="text-xs text-ink-400"><summary className="cursor-pointer">{tr ? "Teknik olay kaydı" : "Technical event detail"}</summary><p className="mt-1 whitespace-pre-wrap break-words">{detail || "—"}</p></details>
  </div>;
}

export function SecurityGeoNote({ locale }: { locale: string }) {
  const info = geoInfo();
  return <p className="text-[11px] leading-relaxed text-ink-500">{locale === "tr"
    ? "IP konumu yaklaşık ağ konumudur; kişinin kimliğini veya fiziksel adresini kanıtlamaz. VPN, mobil ağ ve veri güncelliği sonucu etkileyebilir. Bilinmeyen alanlar tahmin edilmez. IP sorguları sunucuda çevrimdışı yapılır. "
    : "IP location approximates the network, not a person's identity or street address. VPNs, mobile networks and data age affect accuracy. Unknown fields are not guessed. Lookups stay offline on this server. "}
    <a href={GEO_ATTRIBUTION_URL} target="_blank" rel="noreferrer" className="underline">IP geolocation by DB-IP</a> (CC BY 4.0).
    {" "}{info.city ? `${locale === "tr" ? "Veri sürümü" : "Database release"}: ${info.month}.` : locale === "tr" ? "Konum veritabanı kullanılamıyor; konumlar bilinmiyor olarak gösterilir." : "Location database unavailable; locations are shown as unknown."}</p>;
}
