/** Types for geoip-build.mjs (DB-IP Lite CSV -> compact .bin). */
export declare function parseCsvLine(line: string): string[];
export declare function buildGeoFile(options: { input: string | string[]; kind: "city" | "asn"; out: string; source?: string }):
  Promise<{ rows: number; bad: number; v4Count: number; v6Count: number; values: number; bytes: number }>;
export declare function verifyGeoFile(file: string, options?: { minRanges?: number; expect?: [string, string | RegExp][] }):
  { v4: number; v6: number; values: number };
