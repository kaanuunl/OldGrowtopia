/**
 * Verifies the real client's login path end to end.
 *
 *   npm run test:ltoken
 *
 * The mobile Growtopia client sends the web login token in `ltoken`
 * instead of a name/password during ENet login. This test creates
 * that same token with the site's signature and sends it to the server.
 *
 * Uses an existing real account; no test account is created.
 */
import { lookup } from "node:dns/promises";
import { loadEnv } from "./load-env";
loadEnv();

import { Client, PacketTypes, TextPacket } from "growtopia.js";
import { PrismaClient } from "@prisma/client";
import { signToken } from "../game/token";

const HOST = process.env.GAME_HOST ?? "127.0.0.1";
/*
 * The ENet client (growtopia.js, Rust) accepts only IP addresses; a hostname
 * crashes the process with "AddrParseError". Docker exposes `server` by name,
 * so resolve it to IPv4 before connecting.
 */
let HOST_IP = HOST;
const PORT = Number(process.env.GAME_PORT ?? 17091);
const SECRET = process.env.AUTH_SECRET ?? "";
const SITE = process.env.PUBLIC_SITE_URL ?? "https://oldgrowtopia.com";
const PASSWORD = process.env.TEST_PASSWORD ?? "";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

/** Exactly the same token format as the website. */
function mintToken(growId: string, userId: string, at = Date.now()) {
  const original = "requestedName%7C%0Aprotocol%7C225";
  const payload = [original, `growId|${growId}`, `userId|${userId}`, `at|${at}`].join("\n");
  return Buffer.from(`${payload}\nsig|${signToken(payload, SECRET)}`, "utf8").toString("base64");
}


/**
 * Fetches a real token from the web login endpoint.
 *
 * Follows the phone's path: submit the login form and receive a signed
 * token. This catches mismatched AUTH_SECRET values between site and game.
 */
async function fetchRealToken(growId: string, password: string): Promise<string> {
  const clientData = Buffer.from("requestedName|\nprotocol|225", "utf8").toString("base64");

  const res = await fetch(`${SITE}/player/growid/login/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ growId, password, _token: clientData }).toString(),
  });

  const json = (await res.json()) as { status?: string; token?: string; message?: string };
  if (json.status !== "success") throw new Error(json.message ?? "login rejected");
  return json.token ?? "";
}

/**
 * Connects and attempts login with the supplied token.
 *
 * Returns acceptance and received text, including the rejection reason.
 */
function tryLogin(ltoken: string): Promise<{ accepted: boolean; text: string }> {
  return new Promise((resolve) => {
    const client = new Client({
      enet: {
        ip: "0.0.0.0",
        port: 0,
        maxPeers: 4,
        useNewPacket: { asClient: true },
        useNewServerPacket: false,
      },
    });

    let accepted = false;
    let text = "";
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      resolve({ accepted, text });
    };

    client.on("ready", () => client.connect(HOST_IP, PORT));
    client.on("error", () => finish());

    client.on("connect", (netID) => {
      // Like the real client: only protocol + token
      setTimeout(() => {
        client.send(
          netID,
          0,
          TextPacket.from(PacketTypes.STR, [`protocol|225`, `ltoken|${ltoken}`].join("\n")),
        );
      }, 300);
    });

    client.on("raw", (_netID, _channelID, data) => {
      const body = data.subarray(4).toString("utf8").replace(/\u0000/g, "");
      text += body;
      if (body.includes("OnSuperMainStartAcceptLogonHrdxs47254722215a")) accepted = true;
      if (body.includes("logon_fail")) finish();
    });

    client.listen();
    setTimeout(finish, 3000);
  });
}

async function main() {
  HOST_IP = (await lookup(HOST, { family: 4 })).address;
  if (!SECRET) {
    console.log("AUTH_SECRET unavailable - cannot run test");
    process.exit(1);
  }

  const db = new PrismaClient();

  // Use a real account; do not insert fabricated data
  const user = await db.user.findFirst({
    where: process.env.TEST_GROWID ? { growIdKey: process.env.TEST_GROWID.toLowerCase() } : undefined,
    select: { id: true, growId: true, online: true },
    orderBy: { createdAt: "asc" },
  });

  if (!user) {
    console.log("No accounts in the database - register on the site first");
    await db.$disconnect();
    process.exit(1);
  }

  console.log(`Account: ${user.growId}\n`);

  console.log("Valid token");
  const ok = await tryLogin(mintToken(user.growId, user.id));
  check("Login is accepted", ok.accepted, ok.text.slice(0, 120));

  console.log("\nForged token");
  const forged = (() => {
    const payload = `growId|${user.growId}\nuserId|${user.id}\nat|${Date.now()}`;
    return Buffer.from(`${payload}\nsig|00000000`, "utf8").toString("base64");
  })();
  const bad = await tryLogin(forged);
  check("Invalid signature is rejected", !bad.accepted);
  /*
   * Rejection reasons are in English.
   *
   * In-game text matches the client's English UI, item names, and world
   * menu. The website language is selected independently (see src/i18n).
   */
  check(
    "Reason is reported",
    bad.text.includes("Could not verify your login"),
    bad.text.slice(0, 120),
  );

  console.log("\nExpired token");
  const old = await tryLogin(mintToken(user.growId, user.id, Date.now() - 2 * 60 * 60 * 1000));
  check("Old token is rejected", !old.accepted);

  console.log("\nToken for another identity");
  const spoof = await tryLogin(mintToken("baskasi", user.id));
  check("GrowID mismatch is rejected", !spoof.accepted, spoof.text.slice(0, 120));

  if (PASSWORD) {
    console.log("\nFull chain: web endpoint -> token -> game server");
    try {
      const real = await fetchRealToken(user.growId, PASSWORD);
      check("Web endpoint returns a token", real.length > 0);
      check(
        "Token is signed",
        Buffer.from(real, "base64").toString("utf8").includes("\nsig|"),
      );
      const chain = await tryLogin(real);
      check("The same token logs into the game", chain.accepted, chain.text.slice(0, 140));

      /*
        "Remember me" refresh: the client sends its saved token to checktoken.
        Without this endpoint, it reported "Could not verify your login".
      */
      console.log("\nToken refresh (checktoken)");
      const clientData = Buffer.from("requestedName|\nprotocol|225", "utf8").toString("base64");
      const hop = await fetch(`${SITE}/player/growid/checktoken`, {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ refreshToken: real, clientData }).toString(),
      });
      check(
        "checktoken redirects to validation with 307",
        hop.status === 307 && (hop.headers.get("location") ?? "").endsWith("/player/growid/validate/checktoken"),
        `${hop.status} ${hop.headers.get("location")}`,
      );
      const refresh = async (refreshToken: string) => {
        const res = await fetch(`${SITE}/player/growid/validate/checktoken`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ refreshToken, clientData }).toString(),
        });
        return (await res.json()) as { status?: string; token?: string; message?: string };
      };
      const renewed = await refresh(real);
      check("Valid token is refreshed", renewed.status === "success" && !!renewed.token, JSON.stringify(renewed).slice(0, 140));
      if (renewed.token) {
        const again = await tryLogin(renewed.token);
        check("Refreshed token logs into the game", again.accepted, again.text.slice(0, 140));
      }
      // An unencoded request body turns `+` into a space
      const rawBody = `refreshToken=${real}&clientData=${clientData}`;
      const raw = await fetch(`${SITE}/player/growid/validate/checktoken`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: rawBody,
      });
      const rawJson = (await raw.json()) as { status?: string };
      check(
        "A token without URL encoding is also refreshed",
        rawJson.status === "success",
        `${real.includes("+") ? "token contains +" : "token has no +"} ${JSON.stringify(rawJson).slice(0, 100)}`,
      );
      const forged = Buffer.from(
        Buffer.from(real, "base64").toString("utf8").replace(/role\|\w+/, "role|DEVELOPER").replace(/growId\|\w+/, "growId|baskasi"),
        "utf8",
      ).toString("base64");
      check("Tampered token is rejected", (await refresh(forged)).status === "error");
      check("Empty token is rejected", (await refresh("")).status === "error");
    } catch (e) {
      check("Token is fetched from web endpoint", false, String(e).slice(0, 140));
    }
  } else {
    console.log("\nFull chain skipped (TEST_PASSWORD is not set)");
  }

  // Do not leave the account online after the test login
  await db.user.update({ where: { id: user.id }, data: { online: user.online } });
  await db.$disconnect();

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
