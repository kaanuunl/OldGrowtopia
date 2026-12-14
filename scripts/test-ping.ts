/**
 * Verifies the probe is answered even before entering a world.
 *
 *   npm run test:ping   (the game server must be up)
 *
 * While waiting for the item data, the real client probes "are you alive?".
 * As long as this check stayed inside the world condition, the packet was
 * dropped unprocessed; after three unanswered probes the client cut the
 * connection.
 *
 * This test sets up exactly that situation: it logs in, sends the probe
 * BEFORE ENTERING A WORLD and waits for the reply.
 */
import { lookup } from "node:dns/promises";
import { loadEnv } from "./load-env";
loadEnv();

import { Client, PacketTypes, TankPacket, TextPacket } from "growtopia.js";
import { PrismaClient } from "@prisma/client";
import { signToken } from "../game/token";

const HOST = process.env.GAME_HOST ?? "127.0.0.1";
/*
 * The ENet client (growtopia.js, Rust) accepts only IPs; given a name it
 * brings the whole process down with "AddrParseError". In Docker the server
 * is reached by the name `server`, so the name is resolved to IPv4 before
 * connecting.
 */
let HOST_IP = HOST;
const PORT = Number(process.env.GAME_PORT ?? 17091);
const SECRET = process.env.AUTH_SECRET ?? "";

/** Packet types of the game's tank packets. */
const PING_REQUEST = 22;
const PING_REPLY = 21;

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

/** Produces a token signed in the same format as the site. */
function mintToken(growId: string, userId: string) {
  const payload = [
    "requestedName%7C%0Aprotocol%7C225",
    `growId|${growId}`,
    `userId|${userId}`,
    `at|${Date.now()}`,
  ].join("\n");

  return Buffer.from(`${payload}\nsig|${signToken(payload, SECRET)}`, "utf8").toString("base64");
}

async function main() {
  HOST_IP = (await lookup(HOST, { family: 4 })).address;
  if (!SECRET) {
    console.log("AUTH_SECRET could not be read");
    process.exit(1);
  }

  const db = new PrismaClient();
  const user = await db.user.findFirst({
    where: process.env.TEST_GROWID ? { growIdKey: process.env.TEST_GROWID.toLowerCase() } : undefined,
    select: { id: true, growId: true },
    orderBy: { createdAt: "asc" },
  });
  await db.$disconnect();

  if (!user) {
    console.log("No account in the database");
    process.exit(1);
  }

  console.log(`Account: ${user.growId}\n`);

  const result = await new Promise<{ loggedIn: boolean; replies: number }>((resolve) => {
    const client = new Client({
      enet: {
        ip: "0.0.0.0",
        port: 0,
        maxPeers: 4,
        useNewPacket: { asClient: true },
        useNewServerPacket: false,
      },
    });

    let loggedIn = false;
    let replies = 0;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      resolve({ loggedIn, replies });
    };

    client.on("ready", () => client.connect(HOST_IP, PORT));
    client.on("error", () => finish());

    client.on("connect", (netID) => {
      // 1) Log in with the token like a real client
      setTimeout(() => {
        client.send(
          netID,
          0,
          TextPacket.from(
            PacketTypes.STR,
            `protocol|225\nltoken|${mintToken(user.growId, user.id)}`,
          ),
        );
      }, 300);

      /*
       * 2) Probe BEFORE ENTERING A WORLD.
       *
       * The real client probes at exactly this point too - on the loading screen.
       */
      for (const delay of [900, 1400, 1900]) {
        setTimeout(() => {
          client.send(netID, 0, TankPacket.from({ type: PING_REQUEST, netID: 0 }));
        }, delay);
      }
    });

    client.on("raw", (_netID, _channelID, data) => {
      const text = data.subarray(4).toString("utf8").replace(/\0/g, "");
      if (text.includes("OnSuperMainStartAcceptLogonHrdxs")) loggedIn = true;

      // Tank packet: read the type byte
      if (data.length >= 5 && data.readInt32LE(0) === 4 && data.readUInt8(4) === PING_REPLY) {
        replies++;
      }
    });

    client.listen();
    setTimeout(finish, 3500);
  });

  console.log("Login");
  check("Login with the token was accepted", result.loggedIn);

  console.log("\nProbe before entering a world");
  check(
    "The server answers the probe",
    result.replies > 0,
    `${result.replies} replies received`,
  );
  check(
    "Every probe got a reply",
    result.replies >= 3,
    `3 sent, ${result.replies} replies`,
  );

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
