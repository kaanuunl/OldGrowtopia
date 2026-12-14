/** Regression for the database fixture guard; never opens a database or starts a service. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { assertIsolatedTest } from "./assert-isolated-test";

const outputDir = resolve(".cache", "vps-setup");
mkdirSync(outputDir, { recursive: true });
const workspace = mkdtempSync(join(outputDir, "guard-regression-"));
const testDir = join(workspace, ".cache", "vps-test");
const database = join(testDir, "site.db");
const env: Partial<NodeJS.ProcessEnv> = {
  TEST_ISOLATED: "true",
  GAME_DB_HOST: "127.0.0.1",
  GAME_DB_NAME: "oldgrowtopia_test",
  DATABASE_URL: `file:${database.replaceAll("\\", "/")}`,
};
let assertions = 0;
function allowed(overrides: Partial<NodeJS.ProcessEnv>) {
  assert.doesNotThrow(() => assertIsolatedTest({ ...env, ...overrides }, workspace));
  assertions++;
}
function denied(overrides: Partial<NodeJS.ProcessEnv>) {
  assert.throws(() => assertIsolatedTest({ ...env, ...overrides }, workspace), /isolated/);
  assertions++;
}

try {
  allowed({});
  allowed({ GAME_DB_HOST: "localhost" });
  allowed({ GAME_DB_HOST: "::1" });
  allowed({ DATABASE_URL: pathToFileURL(database).href });
  allowed({ GAME_DB_HOST: "mariadb", DATABASE_URL: "file:/data/site.db", TEST_ISOLATED: undefined });
  denied({ TEST_ISOLATED: undefined });
  denied({ TEST_ISOLATED: "1" });
  denied({ GAME_DB_HOST: "192.0.2.10" });
  denied({ GAME_DB_HOST: "127.0.0.1.example.invalid" });
  denied({ GAME_DB_NAME: "oldgrowtopia" });
  denied({ GAME_DB_NAME: "oldgrowtopia_test;DROP DATABASE oldgrowtopia" });
  denied({ DATABASE_URL: "file:.cache/vps-test/site.db" });
  denied({ DATABASE_URL: `file:${join(workspace, "prisma", "dev.db")}` });
  denied({ DATABASE_URL: `file:${join(workspace, ".cache", "vps-test-copy", "site.db")}` });
  denied({ DATABASE_URL: `file:${join(testDir, "..", "live.db")}` });
  denied({ DATABASE_URL: `file:${testDir}` });
  denied({ DATABASE_URL: `${env.DATABASE_URL}?mode=rw` });
  denied({ DATABASE_URL: `${env.DATABASE_URL}\0` });
  denied({ DATABASE_URL: `file:${testDir.replaceAll("\\", "/")}/%2e%2e/live.db` });
  denied({ DATABASE_URL: `${env.DATABASE_URL}%00` });
  denied({ DATABASE_URL: `${env.DATABASE_URL}%ZZ` });
  denied({ DATABASE_URL: "mysql://test.invalid/test" });
  denied({ GAME_DB_HOST: "mariadb" });

  mkdirSync(testDir, { recursive: true });
  const outside = join(workspace, "live");
  mkdirSync(outside);
  const linked = join(testDir, "linked");
  symlinkSync(outside, linked, process.platform === "win32" ? "junction" : "dir");
  denied({ DATABASE_URL: `file:${join(linked, "site.db")}` });
  console.log(`Result: ${assertions} passed, 0 failed`);
} finally {
  // Delete only the exact temporary fixture created within the verification directory.
  const within = relative(outputDir, workspace);
  assert.ok(within && within !== ".." && !within.startsWith(`..${sep}`) && !isAbsolute(within));
  rmSync(workspace, { recursive: true, force: true });
}
