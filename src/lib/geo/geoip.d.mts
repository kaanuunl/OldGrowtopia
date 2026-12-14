/** Types for geoip.mjs (offline DB-IP lookups, shared by the site and scripts/ops-monitor.mjs). */
export type GeoAnswer = {
  ip: string;
  /** Private/loopback/link-local: never has a country. */
  private: boolean;
  country: string | null;
  region: string | null;
  city: string | null;
  /** "AS9121" */
  asn: string | null;
  org: string | null;
};
export type GeoFileInfo = { source: string; builtAt: number; ranges: number } | null;
export type GeoReader = {
  lookup(ip: string | null | undefined): GeoAnswer | null;
  info(): { dir: string; month: string; city: GeoFileInfo; asn: GeoFileInfo };
  close(): void;
};
export declare const GEO_MAGIC: string;
export declare const GEO_HEADER: number;
export declare const NO_VALUE: number;
export declare const GEO_ATTRIBUTION: string;
export declare const GEO_ATTRIBUTION_URL: string;
export declare function normalizeIp(value: unknown): string | null;
export declare function extractIp(text: unknown): string | null;
export declare function ipv4ToInt(ip: string): number;
export declare function ipv6ToBigInt(ip: string): bigint;
export declare function isPrivateIp(ip: string): boolean;
export declare function flagEmoji(code: string | null | undefined): string;
export declare function openGeoFile(file: string): { fd: number; file: string; v4Count: number; v6Count: number; strCount: number; source: string; builtAt: number };
export declare function lookupValue(g: ReturnType<typeof openGeoFile>, ip: string): string | null;
export declare function createGeoReader(dir?: string): GeoReader;
export declare function geoLookup(ip: string | null | undefined): GeoAnswer | null;
export declare function geoInfo(): ReturnType<GeoReader["info"]>;
export declare function closeGeoReader(): void;
