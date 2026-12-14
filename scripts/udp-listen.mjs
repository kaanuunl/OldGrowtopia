import dgram from "node:dgram";

/**
 * Raw UDP listener - a diagnostic tool.
 *
 *   npm run udp
 *
 * The game server logs nothing until the ENet handshake is complete.
 * This script writes EVERY datagram arriving at the port, even malformed
 * ones. That gives a definite answer to "is the client sending UDP?".
 *
 * The game server uses the same port, so it must be stopped first:
 *   npx pm2 stop game-server      (dev server: dev-game)
 *   npm run udp
 *   ... try from the phone ...
 *   Ctrl+C
 *   npx pm2 start game-server     (dev server: dev-game)
 */

const PORT = Number(process.argv[2] ?? process.env.GAME_PORT ?? 17091);

const socket = dgram.createSocket("udp4");
let count = 0;
const seen = new Map();

socket.on("listening", () => {
  const a = socket.address();
  console.log("");
  console.log(`  Listening on UDP ${a.address}:${a.port}.`);
  console.log("  Open the game on the phone. Every packet that arrives will show up below.");
  console.log("  Press Ctrl+C to finish.");
  console.log("");
});

socket.on("message", (msg, from) => {
  count++;
  const key = `${from.address}:${from.port}`;
  seen.set(key, (seen.get(key) ?? 0) + 1);

  const time = new Date().toTimeString().slice(0, 8);
  const preview = msg.subarray(0, 24).toString("hex").replace(/(..)/g, "$1 ").trim();

  console.log(`  ${time}  ${key.padEnd(22)} ${msg.length} bytes  ${preview}`);
});

socket.on("error", (err) => {
  console.error(`  error: ${err.message}`);
  if (err.message.includes("EADDRINUSE")) {
    console.error("  Port in use - stop the game server first: npx pm2 stop game-server (dev server: dev-game)");
  }
  process.exit(1);
});

function summary() {
  console.log("");
  if (count === 0) {
    console.log("  No UDP packet arrived.");
    console.log("  The client is not sending data to this port, or the packets are dropped on the way.");
  } else {
    console.log(`  Total ${count} packets, from ${seen.size} different sources:`);
    for (const [key, n] of seen) console.log(`    ${key}  ${n} packets`);
    console.log("");
    console.log("  UDP is getting through - the blocker is not on the network side.");
  }
  console.log("");
  process.exit(0);
}

process.on("SIGINT", summary);
process.on("SIGTERM", summary);

socket.bind(PORT, "0.0.0.0");
