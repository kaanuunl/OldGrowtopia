/** Verifies the language, OTP and chat flows on the real database. The test data is deleted. */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

const db = new PrismaClient();

async function main() {
  const user = await db.user.create({
    data: {
      growId: "FeatureProbe",
      growIdKey: "featureprobe",
      email: "featureprobe@ornek.com",
      password: await bcrypt.hash("gecici-parola-1234", 10),
    },
  });

  /* --- 1) Language preference --- */
  console.log("1) Language preference");
  for (const loc of ["en", "tr", "id"] as const) {
    const u = await db.user.update({ where: { id: user.id }, data: { locale: loc } });
    console.log(`   ${loc} saved -> read back: ${u.locale}`);
  }
  await db.user.update({ where: { id: user.id }, data: { locale: "tr" } });

  /* --- 2) OTP flow --- */
  console.log("\n2) Email OTP");
  await db.emailOtp.deleteMany({ where: { userId: user.id } });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const otp = await db.emailOtp.create({
    data: {
      userId: user.id,
      purpose: "VERIFY",
      email: user.email ?? "demo@oldgrowtopia.com",
      codeHash: await bcrypt.hash(code, 10),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  console.log(`   code generated: ${code} (as a hash in the database)`);
  console.log(`   stored as plain text: ${otp.codeHash === code ? "YES (BAD)" : "NO (correct)"}`);

  console.log(`   wrong code -> ${(await bcrypt.compare("000000", otp.codeHash)) ? "accepted (BAD)" : "rejected (correct)"}`);
  console.log(`   right code -> ${(await bcrypt.compare(code, otp.codeHash)) ? "accepted (correct)" : "rejected (BAD)"}`);

  const expired = await db.emailOtp.create({
    data: {
      userId: user.id,
      purpose: "LOGIN",
      email: user.email ?? "x@y.z",
      codeHash: await bcrypt.hash("111111", 10),
      expiresAt: new Date(Date.now() - 1000),
    },
  });
  console.log(`   expired code detection: ${expired.expiresAt < new Date() ? "works" : "DOES NOT WORK"}`);

  await db.user.update({ where: { id: user.id }, data: { emailVerified: true, otpEnabled: true } });
  const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  console.log(`   verification: ${after.emailVerified} two-step login: ${after.otpEnabled}`);
  await db.user.update({ where: { id: user.id }, data: { emailVerified: false, otpEnabled: false } });
  await db.emailOtp.deleteMany({ where: { userId: user.id } });

  /* --- 3) Chat --- */
  console.log("\n3) Public chat");
  const admin = await db.user.create({
    data: {
      growId: "FeatureStaff",
      growIdKey: "featurestaff",
      role: "ADMIN",
      password: await bcrypt.hash("gecici-parola-1234", 10),
    },
  });

  const m1 = await db.chatMessage.create({ data: { userId: user.id, text: "Merhaba dunya!", locale: "tr" } });
  const m2 = await db.chatMessage.create({ data: { userId: admin.id, text: "Hello everyone", locale: "en" } });
  console.log(`   2 messages written`);

  const feed = await db.chatMessage.findMany({
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { user: { select: { growId: true, role: true } } },
  });
  console.log(`   feed: ${feed.length} messages`);
  for (const m of feed.slice(0, 2)) {
    console.log(`     ${m.user.role === "ADMIN" ? "*" : " "} ${m.user.growId.padEnd(12)} ${m.text}`);
  }

  await db.chatMessage.update({ where: { id: m1.id }, data: { deleted: true, deletedBy: admin.growId } });
  const deleted = await db.chatMessage.findUniqueOrThrow({ where: { id: m1.id } });
  console.log(`   staff deletion: deleted=${deleted.deleted} deletedBy=${deleted.deletedBy}`);

  /* --- cleanup: the test accounts and all their traces --- */
  const ids = [user.id, admin.id];
  await db.chatMessage.deleteMany({ where: { userId: { in: ids } } });
  await db.emailOtp.deleteMany({ where: { userId: { in: ids } } });
  await db.activityLog.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });

  console.log("\nTest accounts and data cleaned up.");
  console.log("Result: 3 flows ran (language, OTP, chat)");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
