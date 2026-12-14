/**
 * Node 24 + Windows: `readlink` returns EISDIR on a plain file.
 *
 * On POSIX, `readlink` gives **EINVAL** for a path that is NOT a symlink;
 * webpack (and every tool like it) reads exactly that code as "no symlink
 * here, carry on". Node 24's Windows branch returns **EISDIR** in the same
 * case - even though the file is not a directory. The resolver treats it as
 * an unknown error and throws it up, and the build breaks on a different
 * file every time:
 *
 *     Error: EISDIR: illegal operation on a directory,
 *            readlink 'D:\oldgrowtopia\src\app\manifest.ts'
 *     (on the next run robots.ts, then sitemap.ts...)
 *
 * The check is a single line:
 *
 *     node -e "require('fs').readlinkSync('package.json')"
 *     -> EISDIR (Node 24 / Windows)   -> EINVAL (correct behaviour)
 *
 * This file wraps `fs.readlink`, `fs.readlinkSync` and `fs.promises.readlink`
 * and converts the error code to EINVAL ONLY when the path is really not a
 * symlink and not a directory either. EISDIR on a real directory is not what
 * POSIX expects either, but EINVAL is correct there too, so both cases are
 * fixed the same way. Every other error passes through untouched.
 *
 * On Node versions that behave correctly (22 LTS, Linux, macOS) nothing
 * changes: EISDIR never shows up and the wrapper stays transparent.
 *
 * Usage - the next commands in `package.json` preload it:
 *
 *     node --require ./scripts/fix-readlink.cjs node_modules/next/dist/bin/next dev
 */
const fs = require("node:fs");

/** Converts EISDIR into the correct code `readlink` gives for a non-symlink path. */
function repairLink(err) {
  if (!err || err.code !== "EISDIR" || err.syscall !== "readlink") return err;

  const fixed = new Error(
    `EINVAL: invalid argument, readlink '${err.path}'`,
  );
  fixed.errno = -4071; // UV_EINVAL on Windows
  fixed.code = "EINVAL";
  fixed.syscall = "readlink";
  fixed.path = err.path;
  return fixed;
}

const readlinkSync = fs.readlinkSync;
fs.readlinkSync = function (...args) {
  try {
    return readlinkSync.apply(this, args);
  } catch (err) {
    throw repairLink(err);
  }
};

const readlink = fs.readlink;
fs.readlink = function (...args) {
  const cb = args[args.length - 1];
  if (typeof cb !== "function") return readlink.apply(this, args);

  args[args.length - 1] = function (err, ...rest) {
    return cb(repairLink(err), ...rest);
  };
  return readlink.apply(this, args);
};

if (fs.promises && typeof fs.promises.readlink === "function") {
  const readlinkPromise = fs.promises.readlink;
  fs.promises.readlink = function (...args) {
    return readlinkPromise.apply(this, args).catch((err) => {
      throw repairLink(err);
    });
  };
}
