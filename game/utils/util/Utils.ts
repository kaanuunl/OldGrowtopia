import dgram from "dgram";
import { coloredName, siteRoleOf } from "../../roles";

/**
 * Small helpers.
 *
 * GrowServer's original version downloaded mkcert, a ready-made web UI and
 * items.dat here. We need none of that:
 *   - the TLS certificate is under `certs/`, served by `proxy/tls.mjs`
 *   - the web UI is the Next.js app in this repository anyway
 *   - items.dat is in `data/items.dat`, shipped with the repository
 *
 * Code that downloads dependencies was a layer that could reach out to the
 * network at run time and fail silently; it was removed.
 */

export function parseAction(chunk: Buffer): Record<string, string> {
  const data: Record<string, string> = {};
  chunk[chunk.length - 1] = 0;

  const str = chunk.toString("utf-8", 4);
  const lines = str.split("\n");

  lines.forEach((line) => {
    if (line.startsWith("|")) line = line.slice(1);
    const info = line.split("|");

    const key = info[0];
    let val = info[1];

    if (key && val) {
      if (val.endsWith("\x00")) val = val.slice(0, -1);
      data[key] = val;
    }
  });

  return data;
}

export function manageArray(
  arr: string[],
  length: number,
  newItem: string,
): string[] {
  if (arr.length > length) {
    arr.shift();
  }

  const existingIndex = arr.indexOf(newItem);
  if (existingIndex !== -1) {
    arr.splice(existingIndex, 1);
  }

  arr.push(newItem);

  return arr;
}

/**
 * Is the port held by someone else?
 *
 * Checked over UDP - ENet speaks UDP. It used to try listening with
 * `net.createServer()` over TCP and that port always came out free: even
 * with UDP 17091 taken the check said "free" and passed, the server went on
 * to bind ENet and died with an incomprehensible error.
 *
 * This happens exactly when two game servers are on the same machine: the
 * C++ game server and `npm run game` both want UDP 17091; the second one
 * now stops with a proper message.
 *
 * `exclusive: true` is required: UDP sockets bind with SO_REUSEADDR by
 * default and a second bind to the same port silently succeeds.
 */
export const checkPortInUse = (port: number): Promise<boolean> => {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: false });

    const finish = (inUse: boolean) => {
      try {
        socket.close();
      } catch {
        // A faulty socket may already be closed - the result of closing does not matter
      }
      resolve(inUse);
    };

    socket.once("error", () => finish(true));
    socket.once("listening", () => finish(false));
    socket.bind({ port, address: "0.0.0.0", exclusive: true });
  });
};

// Return the current time in seconds (today)
export function getCurrentTimeInSeconds(): number {
  const now = new Date();
  const today_begin = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
  );
  const ms = now.getTime() - today_begin.getTime();
  const sec = Math.floor(ms / 1000);
  return sec;
}

/**
 * Name as shown in the game - the colour comes from the `game/roles.ts` table.
 *
 * Hand-written codes (`w`, `e`, `b`) used to live here and had nothing to
 * do with the colours on the site: the founder looked blue in the game and
 * gold-yellow on the site. Since the table now lives in one place, they can
 * no longer diverge.
 */
export function formatToDisplayName(name: string, role: string): string {
  return coloredName(name, siteRoleOf(role));
}

/**
 * Parse user target from command argument
 * Supports:
 * - /username: Find user by exact username in database
 * - #id: Find user by user ID
 * @param target The target string (e.g., "/testuser1" or "#172")
 * @returns Object with type ("name" or "id") and value
 */
export function parseUserTarget(
  target: string,
): { type: "name" | "id"; value: string | number } | null {
  if (target.startsWith("/")) {
    return { type: "name", value: target.slice(1) };
  } else if (target.startsWith("#")) {
    const id = parseInt(target.slice(1));
    if (isNaN(id)) return null;
    return { type: "id", value: id };
  }
  return null;
}
