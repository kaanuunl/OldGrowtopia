import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { activeSiteBuild, assertSameSiteBuild } from "./backup-site-build.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-build-backup-"));
const previous = process.env.NEXT_DIST_DIR;
try {
  for (const dir of [".next-old", ".next-live", ".next-new"]) {
    fs.mkdirSync(path.join(root, dir));
    fs.writeFileSync(path.join(root, dir, "BUILD_ID"), dir.slice(1));
  }
  process.env.NEXT_DIST_DIR = ".next-old";
  const site = (dir) => [{ name: "site-3000", pm2_env: { NEXT_DIST_DIR: dir, status: "online" } }];
  const live = activeSiteBuild(root, site(".next-live"));
  assert.deepEqual(live, { dir: ".next-live", buildId: "next-live" }, "stale backup environment must not choose the build");
  assert.deepEqual(activeSiteBuild(root, site(".next-new")), { dir: ".next-new", buildId: "next-new" }, "next backup must observe a deployment without restarting the daemon");
  assert.doesNotThrow(() => assertSameSiteBuild(live, { ...live }));
  assert.throws(() => assertSameSiteBuild(live, activeSiteBuild(root, site(".next-new"))), /changed during backup/);
  assert.throws(() => assertSameSiteBuild(live, { ...live, buildId: "replaced" }), /changed during backup/);
  assert.throws(() => activeSiteBuild(root, []), /identify/);
  assert.throws(() => activeSiteBuild(root, [...site(".next-live"), ...site(".next-new")]), /identify/);
  assert.throws(() => activeSiteBuild(root, site("../outside")), /invalid/);
  assert.throws(() => activeSiteBuild(root, site(".next-missing")), /ENOENT/);
  fs.writeFileSync(path.join(root, ".next-new", "BUILD_ID"), "");
  assert.throws(() => activeSiteBuild(root, site(".next-new")), /invalid/);
  console.log("backup build: stale environment, later deploy, deployment race, missing/invalid metadata checks passed");
} finally {
  if (previous === undefined) delete process.env.NEXT_DIST_DIR;
  else process.env.NEXT_DIST_DIR = previous;
  const resolved = fs.realpathSync(root);
  const temp = fs.realpathSync(os.tmpdir());
  if (path.dirname(resolved).toLowerCase() !== temp.toLowerCase() || !path.basename(resolved).startsWith("ogt-build-backup-")) throw new Error("unexpected temporary test directory");
  fs.rmSync(resolved, { recursive: true, force: true });
}
