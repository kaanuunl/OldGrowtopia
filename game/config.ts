import "./env";

/**
 * Game server settings.
 *
 * GrowServer reads these from `config.toml`. Here the site and the game
 * share the same `.env` file: the login token signature has to be produced
 * with the same `AUTH_SECRET` on both sides, so a separate settings file
 * would only let the two sources drift apart.
 */

function str(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.length ? value : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value === "1" || value.toLowerCase() === "true";
}

/** GAME_MAINTENANCE holds a message; empty or "false"/"0"/"off"/"no" means no maintenance. */
function maintenanceMessage(): string {
  const value = str("GAME_MAINTENANCE", "").trim();
  return /^(false|0|off|no)$/i.test(value) ? "" : value;
}

function int(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Asset CDN.
 *
 * The client downloads textures, interface images and sounds from the
 * address announced in the login-accept packet. If the address is wrong the
 * client cannot load ANY texture and draws the Growtopia logo in place of
 * every block - the game looks like it is running but the screen stays blank.
 *
 * `0000/0000` (our old default) returned 401 on Akamai; the valid content
 * path is `0098/CDNContentNN`. NN keeps incrementing: when a new one comes
 * out, change `GAME_CDN_PATH`, no code change is needed.
 */
export const CDN_HOST = str("GAME_CDN_HOST", "ubistatic-a.akamaihd.net");
export const CDN_PATH = str("GAME_CDN_PATH", "0098/CDNContent78/cache/");

export const config = {
  web: {
    /** The externally visible address the client connects to. */
    address: str("GAME_PUBLIC_HOST", "127.0.0.1"),
    /** ENet listening port. */
    port: int("GAME_PORT", 17091),
    ports: [int("GAME_PORT", 17091)],
    cdnHost: CDN_HOST,
    cdnPath: CDN_PATH,
    loginHost: str("LOGIN_HOST", "localhost"),
    /**
     * Scheme of the login page.
     *
     * A hardcoded `https` breaks local runs: with the site served over plain
     * HTTP the client was given `https://localhost:3111/login` and the
     * "recover your account" button failed with a TLS error. The scheme comes
     * from the same source as the cookie settings - SECURE_COOKIES is already
     * the single correct answer to "is the site really HTTPS" (see
     * src/lib/cookie-config.ts).
     */
    loginScheme: bool("SECURE_COOKIES", false) ? "https" : "http",
    // "false" / "0" / "off" count as OFF - see server_data.php/route.ts
    maintenance: {
      enable: maintenanceMessage().length > 0,
      message: maintenanceMessage(),
    },
  },
  server: {
    /**
     * Expected client version (example: "5.55").
     *
     * LEFT EMPTY THE CHECK IS OFF - this is the default. We have no client
     * of our own; players connect with Ubisoft's current client and this
     * would have to be edited by hand on every update. To pin a version,
     * put it in `.env`; players on an older version then see the
     * "UPDATE REQUIRED" message (behaviour from GrowServer v3.2.0).
     */
    clientVersion: str("GAME_CLIENT_VERSION", ""),
    bypassVersionCheck: bool("GAME_VERSION_CHECK", false) === false,
    /** Signature secret of the login tokens - MUST be the SAME as the site's. */
    authSecret: str("AUTH_SECRET", ""),
    /** Width/height of new worlds. */
    logLevel: str("GAME_LOG_LEVEL", "info"),
  },
} as const;

export default config;
