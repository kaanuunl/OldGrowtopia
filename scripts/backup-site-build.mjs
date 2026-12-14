import fs from "node:fs";
import path from "node:path";

/** Resolve the site's own PM2 configuration on every backup, never the backup daemon's inherited environment. */
export function activeSiteBuild(root, processes) {
  const sites = processes.filter((p) => p.name === "site-3000");
  if (sites.length !== 1) throw new Error("cannot identify the site process for the backup");
  const dir = sites[0].pm2_env?.NEXT_DIST_DIR || ".next";
  if (typeof dir !== "string" || !/^\.next[A-Za-z0-9_.-]*$/.test(dir)) throw new Error("invalid site build directory");
  const workspace = fs.realpathSync(root);
  const build = fs.realpathSync(path.join(workspace, dir));
  const relative = path.relative(workspace, build);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("site build is outside the workspace");
  const buildId = fs.readFileSync(path.join(build, "BUILD_ID"), "utf8").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(buildId)) throw new Error("site build ID is missing or invalid");
  return { dir, buildId };
}

export function assertSameSiteBuild(before, after) {
  if (before.dir !== after.dir || before.buildId !== after.buildId) {
    throw new Error("site build changed during backup; retry after deployment finishes");
  }
}
