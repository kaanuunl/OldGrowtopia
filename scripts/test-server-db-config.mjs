// Compile and exercise the native database configuration without opening a database or game socket.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, ".cache", "test-server-db-config");
fs.mkdirSync(output, { recursive: true });
const windows = process.platform === "win32";
const compiler = process.env.CXX || (windows ? "C:\\msys64\\ucrt64\\bin\\g++.exe" : "g++");
const binary = path.join(output, windows ? "probe.exe" : "probe");
const env = { ...process.env };
if (windows) env.PATH = `C:\\msys64\\ucrt64\\bin;${env.PATH || ""}`;
for (const key of ["HOST", "PORT", "USER", "PASSWORD", "NAME"]) delete env[`GAME_DB_${key}`];
const build = spawnSync(compiler, ["-std=c++20", "-Iserver/include", "server/tests/database_config.cpp",
  "server/include/database/database_config.cpp", "server/include/tools/string.cpp", "-lcrypto", "-o", binary],
  { cwd: root, env, encoding: "utf8" });
assert.equal(build.status, 0, build.error?.message || build.stderr || "Configuration probe compilation failed");

const defaults = ["127.0.0.1", "3306", "root", "", "oldgrowtopia"];
const fixture = "host|fixture-host\nuser|fixture-user\npassword|fixture-password";
let checks = 0;
function check(label, overrides = {}, expected = defaults, invalid = false, file = fixture) {
  const cwd = fs.mkdtempSync(path.join(output, "case-"));
  const configPath = path.join(cwd, "mysql_login.txt");
  if (file !== null) fs.writeFileSync(configPath, file);
  const result = spawnSync(binary, expected, { cwd, env: { ...env, ...overrides }, encoding: "utf8" });
  assert.equal(result.status, invalid ? 1 : 0, `${label}: ${result.error?.message || result.stderr}`);
  if (file !== null) assert.equal(fs.readFileSync(configPath, "utf8"), file, `${label}: credentials file changed`);
  else if (Object.keys(overrides).length) assert.equal(fs.existsSync(configPath), false, `${label}: env credentials persisted`);
  checks++;
}
check("legacy defaults", {}, defaults, false, null);
check("legacy file", {}, ["fixture-host", "3306", "fixture-user", "fixture-password", "oldgrowtopia"]);
const configured = { GAME_DB_HOST: "127.0.0.1", GAME_DB_PORT: "3307", GAME_DB_USER: "test-user",
  GAME_DB_PASSWORD: "test-secret|with'quotes", GAME_DB_NAME: "oldgrowtopia_test" };
const expected = ["127.0.0.1", "3307", "test-user", configured.GAME_DB_PASSWORD, "oldgrowtopia_test"];
check("environment overrides file", configured, expected);
check("environment without file", configured, expected, false, null);
check("explicit empty password", { ...configured, GAME_DB_PASSWORD: "" }, ["127.0.0.1", "3307", "test-user", "", "oldgrowtopia_test"]);
check("maximum port", { ...configured, GAME_DB_PORT: "65535" }, ["127.0.0.1", "65535", "test-user", configured.GAME_DB_PASSWORD, "oldgrowtopia_test"]);
check("64-character identifier", { ...configured, GAME_DB_NAME: "x".repeat(64) }, [...expected.slice(0, 4), "x".repeat(64)]);
for (const name of ["", "x".repeat(65), "test;DROP_DATABASE", "test`name", "test'name", "../test", "tést"]) {
  check("invalid database identifier", { ...configured, GAME_DB_NAME: name }, expected, true);
}
for (const port of ["", "0", "65536", "-1", "+3306", "3306.5", "3306x", "99999999999999999999"]) {
  check("invalid port", { ...configured, GAME_DB_PORT: port }, expected, true);
}
check("empty host", { ...configured, GAME_DB_HOST: "" }, expected, true);
check("empty user", { ...configured, GAME_DB_USER: "" }, expected, true);
console.log(`Native database configuration: ${checks} checks passed (no database connection).`);
