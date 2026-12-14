import { lstatSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Keep destructive integration fixtures away from the deployed databases. */
export function assertIsolatedTest(
  env: Partial<NodeJS.ProcessEnv> = process.env,
  workspace = process.cwd(),
) {
  // Preserve the isolated Docker stack's existing contract.
  if (env.GAME_DB_HOST === "mariadb" && env.DATABASE_URL === "file:/data/site.db") return;

  const denied = () => {
    throw new Error("Run only in the isolated Docker test stack or an explicitly isolated local test environment.");
  };
  if (env.TEST_ISOLATED !== "true" ||
      !["127.0.0.1", "::1", "localhost"].includes(env.GAME_DB_HOST ?? "") ||
      !/^[A-Za-z0-9_]+_test$/.test(env.GAME_DB_NAME ?? "")) denied();

  const url = env.DATABASE_URL ?? "";
  if (!url.startsWith("file:")) denied();
  let sqlitePath: string;
  try {
    sqlitePath = url.startsWith("file://") ? fileURLToPath(url) : decodeURIComponent(url.slice(5));
  } catch {
    return denied();
  }
  if (!isAbsolute(sqlitePath) || /[?#\0]/.test(sqlitePath)) denied();

  const root = resolve(workspace);
  const testDir = resolve(root, ".cache", "vps-test");
  const database = resolve(sqlitePath);
  const within = relative(testDir, database);
  if (!within || within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within)) denied();

  // A junction or symlink inside the workspace could otherwise send writes to a live database.
  for (let current = database; current !== root; current = dirname(current)) {
    try {
      if (lstatSync(current).isSymbolicLink()) denied();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
