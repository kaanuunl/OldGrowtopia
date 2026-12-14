/**
 * Prints the signed session cookie for the oldest account (name=value).
 *
 * The screenshot setup (docker/shots) uses it to capture logged-in pages.
 *   npx tsx scripts/print-session-cookie.ts
 */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import { signSession } from "../src/lib/session";
import { SESSION_COOKIE_NAME } from "../src/lib/cookie-config";

async function main() {
  const db = new PrismaClient();
  const user = await db.user.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true, growId: true, role: true, sessionVersion: true },
  });
  await db.$disconnect();
  if (!user) throw new Error("No account in the database");
  const token = await signSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion });
  process.stdout.write(`${SESSION_COOKIE_NAME}=${token}`);
}

void main();
