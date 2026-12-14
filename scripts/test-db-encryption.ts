/** Verifies that the email written to the database is really encrypted. */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { encrypt, decrypt, blindIndex } = require("../src/lib/crypto");

const db = new PrismaClient();

async function main() {
  const email = "gizli.kullanici@ornek.com";
  const growId = "EncTest" + Date.now().toString().slice(-6);

  const user = await db.user.create({
    data: {
      growId,
      growIdKey: growId.toLowerCase(),
      email: encrypt(email),
      emailKey: blindIndex(email),
      password: await bcrypt.hash("cok-guclu-bir-sifre", 12),
    },
  });

  // Read with raw SQL: skip the Prisma layer and look at the value on disk
  const raw: Array<{ email: string | null; emailKey: string | null; password: string }> =
    await db.$queryRawUnsafe(`SELECT email, emailKey, password FROM User WHERE id = '${user.id}'`);
  const row = raw[0];

  let pass = 0;
  let fail = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    if (ok) { pass++; console.log(`  [PASS] ${name}`); }
    else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
  };

  console.log("Data on disk");
  console.log(`  email column : ${String(row.email).slice(0, 46)}...`);
  console.log(`  emailKey column: ${String(row.emailKey).slice(0, 32)}...`);
  console.log(`  password column: ${String(row.password).slice(0, 32)}...`);
  console.log("");

  check("Email is not plain text on disk", !String(row.email).includes("gizli.kullanici"));
  check("Email has the encrypted prefix", String(row.email).startsWith("enc:v1:"));
  check("Blind index does not contain plain text", !String(row.emailKey).includes("gizli"));
  check("Password is a bcrypt hash", String(row.password).startsWith("$2"));
  check("Password cannot be reversed (hash)", !String(row.password).includes("cok-guclu"));
  check("The application layer can decrypt the email", decrypt(row.email) === email);

  // Does searching with the blind index work
  const found = await db.user.findFirst({ where: { emailKey: blindIndex(email) } });
  check("Search on the encrypted field works (blind index)", found?.id === user.id);

  const notFound = await db.user.findFirst({ where: { emailKey: blindIndex("baska@ornek.com") } });
  check("A wrong email is not found", notFound === null);

  await db.user.delete({ where: { id: user.id } });
  console.log("\nTest user deleted.");
  console.log(`Result: ${pass} passed, ${fail} failed`);
  await db.$disconnect();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
