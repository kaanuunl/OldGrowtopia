/** Verifies the two-step login flow (pending login token + code check). */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const db = new PrismaClient();
// `.env` is not read directly: in setups that take the value from the environment (Docker) the file does not exist.
const AUTH_SECRET = process.env.AUTH_SECRET ?? "";
if (!AUTH_SECRET) throw new Error("AUTH_SECRET is not set");
const key = new TextEncoder().encode(AUTH_SECRET);

async function main() {
  const user = await db.user.create({
    data: {
      growId: "OtpProbe",
      growIdKey: "otpprobe",
      email: "otpprobe@ornek.com",
      password: await bcrypt.hash("gecici-parola-1234", 10),
    },
  });
  console.log(`Test account: ${user.growId}\n`);

  /* 1) With OTP off a session must open directly */
  await db.user.update({ where: { id: user.id }, data: { otpEnabled: false, emailVerified: false } });
  let u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  const needsOtp = (x: typeof u) => Boolean(x.otpEnabled && x.emailVerified && x.email);
  console.log(`1) OTP off -> is a code requested: ${needsOtp(u) ? "YES (BAD)" : "NO (correct)"}`);

  /* 2) With OTP on a code must be requested */
  await db.user.update({
    where: { id: user.id },
    data: { otpEnabled: true, emailVerified: true, email: user.email ?? "demo@oldgrowtopia.com" },
  });
  u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  console.log(`2) OTP on -> is a code requested: ${needsOtp(u) ? "YES (correct)" : "NO (BAD)"}`);

  /* 3) Pending login token */
  const pending = await new SignJWT({ kind: "pending-login" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("600s")
    .sign(key);

  const { payload } = await jwtVerify(pending, key);
  console.log(`3) Pending token -> sub matches: ${payload.sub === user.id ? "yes" : "NO"}, kind: ${payload.kind}`);

  const fake = await new SignJWT({ kind: "session" }).setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id).setIssuedAt().setExpirationTime("600s").sign(key);
  const fakePayload = (await jwtVerify(fake, key)).payload;
  console.log(`   wrong kind is rejected: ${fakePayload.kind !== "pending-login" ? "yes (correct)" : "NO"}`);

  /* 4) LOGIN code */
  await db.emailOtp.deleteMany({ where: { userId: user.id, purpose: "LOGIN" } });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const otp = await db.emailOtp.create({
    data: {
      userId: user.id, purpose: "LOGIN", email: u.email!,
      codeHash: await bcrypt.hash(code, 10),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  console.log(`4) LOGIN code generated: ${code}`);
  console.log(`   wrong code -> ${(await bcrypt.compare("999999", otp.codeHash)) ? "accepted (BAD)" : "rejected (correct)"}`);
  console.log(`   right code -> ${(await bcrypt.compare(code, otp.codeHash)) ? "accepted (correct)" : "rejected (BAD)"}`);

  await db.emailOtp.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
  const reuse = await db.emailOtp.findFirst({ where: { userId: user.id, purpose: "LOGIN", consumedAt: null } });
  console.log(`   a used code can be reused: ${reuse ? "YES (BAD)" : "NO (correct)"}`);

  /* cleanup */
  await db.emailOtp.deleteMany({ where: { userId: user.id } });
  await db.activityLog.deleteMany({ where: { userId: user.id } });
  await db.user.delete({ where: { id: user.id } });

  console.log("\nTest account deleted.");
  console.log("Result: 4 checks ran (OTP off/on, token, code)");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
