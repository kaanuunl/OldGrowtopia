import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { economyBrowser } from "./economy-http-browser";

/** Only called with the disposable databases/cookies of test-security-http. */
export async function checkStaffCredentials(prisma: PrismaClient, base: string, cookies: Record<string, string>, check: (name: string, ok: unknown) => void, dir: string) {
  const target = await prisma.user.findUniqueOrThrow({ where: { growIdKey: "httpplayer" } });
  const fresh = () => prisma.user.findUniqueOrThrow({ where: { id: target.id } });
  const browser = await economyBrowser(base, cookies, dir);
  const password = "FixtureResetOnly_16!";
  const deniedEdits: Record<string, string>[] = [{ password }, { email: "changed@example.invalid" }, { clearEmail: "1" }, { growId: "UnexpectedRename", password }];
  try {
    for (const fields of deniedEdits) {
      const result = await browser.editUser("ADMIN", fields);
      const after = await fresh();
      check("moderator credential edit denied before any account mutation: " + Object.keys(fields).join("/"), after.password === target.password && after.email === target.email && after.emailKey === target.emailKey && after.growId === target.growId && after.sessionVersion === target.sessionVersion);
      check("moderator receives no editable credential fields", result.credentialFields === 0);
    }
    check("denied staff resets are recorded for security review", await prisma.securityOutbox.count({ where: { kind: "SITE_PRIVILEGE_ESCALATION", growId: "HttpModerator" } }) >= 4);
    await prisma.emailOtp.create({ data: { userId: target.id, purpose: "LOGIN", email: "fixture@example.invalid", codeHash: "fixture-disabled-code", expiresAt: new Date(Date.now() + 60000) } });
    const owner = await browser.editUser("DEVELOPER", { password });
    const reset = await fresh();
    check("founder can reset a password through the real form", owner.credentialFields === 3 && await bcrypt.compare(password, reset.password));
    check("password reset revokes old sessions and removes pending codes", reset.sessionVersion === target.sessionVersion + 1 && await prisma.emailOtp.count({ where: { userId: target.id } }) === 0);
    const stale = await fetch(base + "/panel/store", { headers: { cookie: cookies.PLAYER }, redirect: "manual" });
    const staleText = await stale.text();
    check("previous player cookie cannot open protected pages after reset", [307, 308].includes(stale.status) || staleText.includes("NEXT_REDIRECT"));
    await browser.editUser("DEVELOPER", { email: "updated@example.invalid" });
    const emailChanged = await fresh();
    check("founder recovery-email reset revokes sessions and verification", !!emailChanged.email && emailChanged.email !== target.email && !emailChanged.emailVerified && !emailChanged.otpEnabled && emailChanged.sessionVersion === reset.sessionVersion + 1);
    await browser.editUser("DEVELOPER", { clearEmail: "1" });
    const emailCleared = await fresh();
    check("founder can remove recovery email and invalidate its sessions", emailCleared.email === null && emailCleared.emailKey === null && emailCleared.sessionVersion === emailChanged.sessionVersion + 1);
    const events = await prisma.securityOutbox.findMany({ where: { kind: "STAFF_CREDENTIALS_CHANGED", userId: target.id } });
    check("each completed reset has a critical security event with actor", events.length === 3 && events.every(e => e.critical && !e.highConfidence && e.actor === "HttpFounder"));
    check("credential audit never records password, hash or email value", events.every(e => ![password, reset.password, "updated@example.invalid"].some(secret => e.detail.includes(secret))));
    check("player receives one in-app notice per completed reset", await prisma.notification.count({ where: { userId: target.id, key: "staffCredentialsChanged" } }) === 3);
  } finally { await browser.close(); }
}
