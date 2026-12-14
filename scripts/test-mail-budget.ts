/**
 * Mail budget rules (src/lib/mail-budget-rules.ts) - pure, no database.
 *
 *   npx tsx scripts/test-mail-budget.ts
 */
import assert from "node:assert/strict";
import { judgeMail, mailHourKey, mailLimits, type MailUsage } from "../src/lib/mail-budget-rules";

const limits = mailLimits({});
const empty: MailUsage = { all: 0, settings: 0, userSettings: 0, userLogin: 0 };

// Defaults: 400 a day, half of it for settings codes, 6/20 per account
assert.deepEqual(limits, { daily: 400, settingsDaily: 200, perUserSettings: 6, perUserLogin: 20 });
assert.equal(mailLimits({ MAIL_DAILY_LIMIT: "1000" }).daily, 1000);
assert.equal(mailLimits({ MAIL_DAILY_LIMIT: "abc" }).daily, 400, "garbage falls back to the default");
assert.equal(mailLimits({ MAIL_DAILY_LIMIT: "3" }).daily, 400, "too small falls back to the default");
assert.equal(mailLimits({ MAIL_DAILY_LIMIT: "12.5" }).daily, 400, "fractions fall back to the default");

// A fresh account on a quiet day may get any code
for (const purpose of ["LOGIN", "VERIFY", "DISABLE"] as const) assert.deepEqual(judgeMail(purpose, empty, limits), { ok: true });

// Per-account limits
assert.equal(judgeMail("VERIFY", { ...empty, userSettings: 5 }, limits).ok, true);
const ownSettings = judgeMail("VERIFY", { ...empty, userSettings: 6 }, limits);
assert.equal(ownSettings.ok, false);
assert.equal(!ownSettings.ok && ownSettings.scope, "account");
assert.equal(judgeMail("DISABLE", { ...empty, userSettings: 6 }, limits).ok, false, "verify and disable share one allowance");
assert.equal(judgeMail("LOGIN", { ...empty, userSettings: 6 }, limits).ok, true, "settings codes do not use up login codes");
assert.equal(judgeMail("LOGIN", { ...empty, userLogin: 19 }, limits).ok, true);
assert.equal(judgeMail("LOGIN", { ...empty, userLogin: 20 }, limits).ok, false);

// Site-wide: settings codes stop at half the budget, login codes keep the rest
const settingsFull = { ...empty, all: 200, settings: 200 };
const refused = judgeMail("VERIFY", settingsFull, limits);
assert.equal(!refused.ok && refused.scope, "site");
assert.equal(judgeMail("LOGIN", settingsFull, limits).ok, true, "the login reserve survives a settings-code flood");
assert.equal(judgeMail("LOGIN", { ...empty, all: 399, settings: 200 }, limits).ok, true);
assert.equal(judgeMail("LOGIN", { ...empty, all: 400, settings: 200 }, limits).ok, false, "nothing beyond the daily cap");

// The account limit is reported before the site limit
const both = judgeMail("VERIFY", { all: 400, settings: 200, userSettings: 6, userLogin: 0 }, limits);
assert.equal(!both.ok && both.scope, "account");

// Hour buckets sort in time order and use UTC
assert.equal(mailHourKey(Date.UTC(2026, 9, 10, 7, 59, 59)), "2026-10-10T07");
assert.ok(mailHourKey(Date.UTC(2026, 9, 9, 23)) < mailHourKey(Date.UTC(2026, 9, 10, 0)));
assert.ok(mailHourKey(Date.UTC(2026, 8, 30, 23)) < mailHourKey(Date.UTC(2026, 9, 1, 0)));

console.log("mail budget rules: all checks passed");
