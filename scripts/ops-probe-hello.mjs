// Connects to the game server over ENet and waits for its first packet (the hello). No login, no account.
// Usage: node probe-hello.mjs <ip> <port> <timeoutMs>; exit 0 = hello received.
import { Client } from "growtopia.js";

const [ip = "127.0.0.1", port = "17091", wait = "10000"] = process.argv.slice(2);
const client = new Client({ enet: { ip: "0.0.0.0", port: 0, useNewPacket: { asClient: true } } });
const done = (code, what) => { console.log(what); process.exit(code); };
setTimeout(() => done(1, "no hello"), Number(wait)).unref?.();
client.on("ready", () => client.connect(ip, Number(port)));
client.on("raw", (...args) => {
  const buf = args.find((a) => Buffer.isBuffer(a) || a instanceof Uint8Array);
  if (buf && Buffer.from(buf).readUInt32LE(0) === 1) done(0, "hello");
});
client.on("error", () => done(1, "error"));
client.listen();
