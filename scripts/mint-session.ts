/**
 * Produces a valid session cookie for local verification.
 * For development/verification only; it does not change the production flow.
 *
 *   npx tsx scripts/mint-session.ts Founder
 */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const realRequire = Module.prototype.require;
// the "server-only" dependency does not work in a standalone script
(Module.prototype as unknown as { require: typeof realRequire }).require = function (
  this: unknown,
  id: string,
) {
  if (id === "server-only") return {};
  return realRequire.apply(this, [id] as never);
} as typeof realRequire;

async function main() {
  // This script produces a session without a password check; it must never run in production.
  if (process.env.NODE_ENV === "production") {
    console.error("This script cannot run in production.");
    process.exit(1);
  }

  const growId = process.argv[2] ?? "Founder";
  const { PrismaClient } = await import("@prisma/client");
  const { signSession } = await import("../src/lib/session");
  const { SESSION_COOKIE_NAME } = await import("../src/lib/cookie-config");

  const db = new PrismaClient();
  const user = await db.user.findUnique({
    where: { growIdKey: growId.toLowerCase() },
    select: { id: true, growId: true, role: true },
  });
  if (!user) {
    console.error(`no such account: ${growId}`);
    process.exit(1);
  }

  const token = await signSession({ sub: user.id, growId: user.growId, role: user.role });
  console.log(`${SESSION_COOKIE_NAME}=${token}`);
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
