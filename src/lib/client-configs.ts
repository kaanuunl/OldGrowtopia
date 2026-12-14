/**
 * Client configurations.
 *
 * When the Growtopia client starts it asks `growtopia1.com` which server to
 * connect to. The files below redirect that name to this server.
 *
 * These profiles only change DNS; they never intercept HTTPS. Since Growtopia
 * 5.59 the client also checks the discovery certificate, so the device must
 * trust the OldGrowtopia CA once (see discovery-ca.ts and the connect page).
 * The separate login page uses our publicly trusted HTTPS domain.
 */

/**
 * Domain names to redirect.
 *
 * Only growtopia1/2.com is redirected - the address where the server address
 * is asked. The login screen loads from our own domain (oldgrowtopia.com);
 * since that serves a valid certificate through Cloudflare, the client
 * uses its publicly trusted certificate. Discovery is trusted through the
 * OldGrowtopia CA installed on the device.
 */
export const GT_DOMAINS = [
  "growtopia1.com",
  "growtopia2.com",
  "www.growtopia1.com",
  "www.growtopia2.com",
] as const;

export type ClientId = "surge" | "shadowrocket" | "quantumult" | "hosts" | "loon";

export type ConfigFile = {
  id: ClientId;
  /** Name of the downloaded file. */
  filename: string;
  /** HTTP content type. */
  contentType: string;
  /** Deep link that imports straight into the app; null if there is none. */
  deepLink: (url: string) => string | null;
  /** File contents. */
  body: (host: string) => string;
};

/* ------------------------------------------------------------------ */

/**
 * Surge profile.
 *
 * Surge does not accept an incomplete profile: a `[Rule]` section must exist
 * and it must end with `FINAL`. A file containing only `[Host]` and `[MITM]`
 * gives the error "Rules must end with FINAL".
 */
function surge(host: string): string {
  const address = host.split(".");
  const directRule = address.length === 4 && address.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
    ? [`IP-CIDR,${host}/32,DIRECT,no-resolve`] : [];
  return [
    "#!name=OldGrowtopia",
    "#!desc=Routes the Growtopia client to the OldGrowtopia server",
    "",
    "[General]",
    "loglevel = notify",
    "dns-server = system, 1.1.1.1, 8.8.8.8",
    "skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, localhost, *.local",
    "ipv6 = false",
    "// ENet uses raw UDP. If a policy has no UDP support, go direct,",
    "// otherwise no packet reaches the game server.",
    "udp-policy-not-supported-behaviour = DIRECT",
    "",
    "[Proxy]",
    "// Traffic goes out directly; no proxy server is used.",
    "",
    "[Proxy Group]",
    "// No group needed.",
    "",
    "[Rule]",
    "// The rule list must end with FINAL - Surge requires it.",
    ...directRule,
    "FINAL,DIRECT",
    "",
    "[Host]",
    ...GT_DOMAINS.map((domain) => `${domain} = ${host}`),
    "",
    "// Growtopia 5.59+ also needs the OldGrowtopia certificate installed with full trust.",
    "",
  ].join("\n");
}

/** Shadowrocket configuration (close to the Surge format). */
function shadowrocket(host: string): string {
  return [
    "#!name=OldGrowtopia",
    "#!desc=Routes the Growtopia client to the OldGrowtopia server",
    "",
    "[General]",
    "bypass-system = true",
    "dns-server = system, 1.1.1.1",
    "skip-proxy = 127.0.0.1, localhost, *.local",
    "// ENet uses raw UDP; let UDP go direct.",
    "udp-policy-not-supported-behaviour = DIRECT",
    "",
    "[Rule]",
    "FINAL,DIRECT",
    "",
    "[Host]",
    ...GT_DOMAINS.map((d) => `${d} = ${host}`),
    "",
    "// DNS-only profile; discovery TLS compatibility depends on the client.",
    "",
  ].join("\n");
}

/** Quantumult X configuration. */
function quantumult(host: string): string {
  return [
    "# OldGrowtopia",
    "# Routes the Growtopia client to the OldGrowtopia server",
    "",
    "[general]",
    "server_check_url=http://www.gstatic.com/generate_204",
    "# ENet uses raw UDP; let UDP go direct.",
    "udp_whitelist=1-65535",
    "",
    "[dns]",
    "no-system",
    ...GT_DOMAINS.map((d) => `address=/${d}/${host}`),
    "",
    "[filter_local]",
    "final, direct",
    "",
    "# DNS-only profile; discovery TLS compatibility depends on the client.",
    "",
  ].join("\n");
}

/** Loon configuration. */
function loon(host: string): string {
  return [
    "#!name=OldGrowtopia",
    "#!desc=Routes the Growtopia client to the OldGrowtopia server",
    "",
    "[General]",
    "dns-server = system, 1.1.1.1",
    "skip-proxy = 127.0.0.1, localhost, *.local",
    "// ENet uses raw UDP; let UDP go direct.",
    "udp-policy-not-supported-behaviour = DIRECT",
    "",
    "[Host]",
    ...GT_DOMAINS.map((d) => `${d} = ${host}`),
    "",
    "[Rule]",
    "FINAL, DIRECT",
    "",
    "// DNS-only profile; discovery TLS compatibility depends on the client.",
    "",
  ].join("\n");
}

/**
 * Plain hosts lines.
 *
 * For Windows, macOS, Linux and rooted Android/iOS. This changes DNS only;
 * the OldGrowtopia CA must be trusted too. The login screen uses our
 * publicly trusted domain.
 */
function hosts(host: string): string {
  return [
    "# OldGrowtopia",
    "# Add these lines to the end of your hosts file.",
    "#   Windows : C:\\Windows\\System32\\drivers\\etc\\hosts",
    "#   macOS   : /etc/hosts",
    "#   Linux   : /etc/hosts",
    "",
    ...GT_DOMAINS.map((d) => `${host}  ${d}`),
    "",
  ].join("\n");
}

/* ------------------------------------------------------------------ */

export const CONFIGS: Record<ClientId, ConfigFile> = {
  surge: {
    id: "surge",
    filename: "oldgrowtopia.conf",
    contentType: "text/plain; charset=utf-8",
    deepLink: (url) => `surge:///install-config?url=${encodeURIComponent(url)}`,
    body: surge,
  },
  shadowrocket: {
    id: "shadowrocket",
    filename: "oldgrowtopia.conf",
    contentType: "text/plain; charset=utf-8",
    deepLink: (url) => `shadowrocket://install?url=${encodeURIComponent(url)}`,
    body: shadowrocket,
  },
  quantumult: {
    id: "quantumult",
    filename: "oldgrowtopia.conf",
    contentType: "text/plain; charset=utf-8",
    deepLink: (url) =>
      `quantumult-x:///update-configuration?remote-resource=${encodeURIComponent(
        JSON.stringify({ server_remote: [`${url}, tag=OldGrowtopia, update-interval=172800`] }),
      )}`,
    body: quantumult,
  },
  loon: {
    id: "loon",
    filename: "oldgrowtopia.conf",
    contentType: "text/plain; charset=utf-8",
    deepLink: (url) => `loon://import?nodelist=${encodeURIComponent(url)}`,
    body: loon,
  },
  hosts: {
    id: "hosts",
    filename: "hosts.txt",
    contentType: "text/plain; charset=utf-8",
    deepLink: () => null,
    body: hosts,
  },
};

export const CLIENT_IDS = Object.keys(CONFIGS) as ClientId[];

export function isClientId(value: string): value is ClientId {
  return Object.hasOwn(CONFIGS, value);
}
