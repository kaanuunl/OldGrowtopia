/**
 * Next CLI wrapper.
 *
 * It has one job: load the `scripts/fix-readlink.cjs` patch through
 * NODE_OPTIONS and run Next. What the patch fixes is written in that file -
 * in short: Node 24's Windows branch returns EISDIR from `readlink` on a
 * plain file, webpack does not recognize it and the build breaks on a random
 * file.
 *
 * Why `node --require ... next build` is not enough: Next spreads the build
 * over child processes (jest-worker) and the command-line `--require` is NOT
 * passed to them. When the patch stays in the main process, the workers give
 * the same error with a different message:
 *
 *     Error: Cannot find module 'D:\...\src\app\robots.ts'
 *     ... at processChild.js
 *
 * NODE_OPTIONS, on the other hand, is an environment variable: it goes to
 * every child process on its own. It was measured to work - the build went
 * through from start to finish with this wrapper and did not without it.
 *
 * Wherever Node behaves correctly (Node 22 LTS, Linux, macOS) the patch
 * stays transparent; there is no hurry to remove this file, but once Node is
 * fixed package.json can go back to the plain `next` command.
 */
const path = require("node:path");
const { spawn } = require("node:child_process");

/*
 * The path is written with FORWARD SLASHES.
 *
 * When parsing NODE_OPTIONS, Node treats a `\` inside quotes as an escape
 * character and swallows the backslashes of a Windows path:
 *
 *     --require "D:\oldgrowtopia\scripts\fix-readlink.cjs"
 *     -> Cannot find module 'D:oldgrowtopiascriptsfix-readlink.cjs'
 *
 * Node accepts both kinds of slash, so converting to forward slashes both
 * ends the problem and keeps the quotes working if the path contains spaces.
 */
const patch = path.join(__dirname, "fix-readlink.cjs").replace(/\\/g, "/");

// Do not add it twice: npm scripts can call each other (prod -> build).
const current = process.env.NODE_OPTIONS ?? "";
if (!current.includes("fix-readlink")) {
  process.env.NODE_OPTIONS = `${current} --require "${patch}"`.trim();
}

const next = path.join(__dirname, "..", "node_modules", "next", "dist", "bin", "next");

const child = spawn(process.execPath, [next, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

child.on("error", (err) => {
  console.error("could not start next:", err.message);
  process.exit(1);
});

/*
 * The exit code is passed through as is: `npm run build` must not look
 * successful after a failed build. For a process killed by a signal we
 * return 1 - the shell sees its own signal separately anyway.
 */
child.on("exit", (code, signal) => {
  process.exit(signal ? 1 : (code ?? 0));
});
