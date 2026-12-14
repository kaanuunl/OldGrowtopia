/** HTTP regression: revoking a session must also close content pages. */
import { loadEnv } from "./load-env";
loadEnv();

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { SignJWT } from "jose";

const base = process.env.SMOKE_BASE ?? "http://127.0.0.1:3000";
const db = new PrismaClient();
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${detail ? ` (${detail})` : ""}`);
  if (ok) passed++; else failed++;
}

async function main() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be configured for this test stack.");
  const growId = `Session${randomUUID().replaceAll("-", "").slice(0,10)}`;
  const user = await db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), password: "test-no-login" } });
  try {
    const item = await db.item.findFirst({ select: { slug: true } });
    if (!item) throw new Error("Seeded item catalog required for item detail regression.");
    const paths = ["/connect", "/faq", "/market", "/pricing", "/status", "/support", `/items/${item.slug}`];
    const token = await new SignJWT({ kind: "session", version: 0, growId, role: "PLAYER" })
      .setProtectedHeader({ alg: "HS256" }).setIssuer("oldgrowtopia").setAudience("site-session")
      .setSubject(user.id).setIssuedAt().setExpirationTime("10m")
      .sign(new TextEncoder().encode(secret));
    const get = async (path: string) => {
      const response = await fetch(`${base}${path}`, {
        redirect: "manual", headers: { Cookie: `ogt_session=${token}`, "Accept-Language": "en" },
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.text();
      const location = response.headers.get("location") ?? "";
      // Next.js can encode a redirect in a streamed RSC/HTML response.
      const denied = ((response.status === 307 || response.status === 308) && location.includes("/login")) ||
        (response.status === 200 && /NEXT_REDIRECT[^<]*\/login/.test(body));
      return { status: response.status, denied };
    };
    for (const path of paths) {
      const result = await get(path);
      check(`active session opens ${path}`, result.status === 200 && !result.denied, String(result.status));
    }
    await db.user.update({ where: { id: user.id }, data: { sessionVersion: 1 } });
    for (const path of paths) {
      const result = await get(path);
      check(`revoked session cannot open ${path}`, result.denied, String(result.status));
    }
    await db.user.update({ where: { id: user.id }, data: { sessionVersion: 0, banned: true } });
    for (const path of paths) {
      const result = await get(path);
      check(`banned account cannot open ${path}`, result.denied, String(result.status));
    }
    await db.user.delete({ where: { id: user.id } });
    const deleted = await get("/market");
    check("deleted account cannot open market", deleted.denied, String(deleted.status));
    const terms = await fetch(`${base}/terms`, { redirect: "manual", signal: AbortSignal.timeout(20000) });
    check("terms remain public", terms.status === 200, String(terms.status));
    await terms.arrayBuffer();
  } finally {
    await db.user.deleteMany({ where: { id: user.id } });
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
