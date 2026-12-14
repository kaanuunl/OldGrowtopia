/** Isolated asset-limit regression tests: no network, database or cache writes. */
import assert from "node:assert/strict";
import Module from "node:module";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { createCacheWriteBudget, readAssetBody } from "../src/app/cache/asset-limits";

async function main() {
  assert.equal((await readAssetBody(new Response("asset"), 5))?.toString(), "asset");
  assert.equal(await readAssetBody(new Response(""), 5), null);

  for (const declaredLength of [undefined, "1"]) {
    let cancelled = false;
    let reads = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        reads++;
        controller.enqueue(new Uint8Array(4));
      },
      cancel() { cancelled = true; },
    });
    const headers = declaredLength ? { "content-length": declaredLength } : undefined;
    assert.equal(await readAssetBody(new Response(body, { headers }), 5), null);
    assert.equal(cancelled, true, "oversized streams are cancelled even without a reliable length header");
    assert.ok(reads <= 3, "reading stops as soon as decoded bytes cross the limit");
  }

  for (const init of [{ headers: { "content-length": "100" } }, { status: 404 }]) {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
    assert.equal(await readAssetBody(new Response(body, init), 5), null);
    assert.equal(cancelled, true, "unneeded upstream bodies are released");
  }

  const failedBody = new ReadableStream<Uint8Array>({
    pull() { throw new Error("disconnected"); },
  });
  await assert.rejects(readAssetBody(new Response(failedBody), 5), /disconnected/);
  assert.equal(failedBody.locked, false, "failed response reader is released");

  const writeWithinBudget = createCacheWriteBudget(10);
  let releaseFirst!: () => void;
  const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const first = writeWithinBudget(6, () => gate);
  let secondWritten = false;
  assert.equal(await writeWithinBudget(6, async () => { secondWritten = true; }), false);
  assert.equal(secondWritten, false, "pending writes reserve disk budget before I/O finishes");
  releaseFirst();
  assert.equal(await first, true);
  await assert.rejects(writeWithinBudget(4, async () => { throw new Error("disk full"); }), /disk full/);
  assert.equal(await writeWithinBudget(4, async () => undefined), true, "failed writes release their reservation");
  assert.equal(await writeWithinBudget(1, async () => undefined), false, "successful writes keep their charge");

  // Exercise the actual public route with isolated disk/CDN adapters.
  const originalRequire = Module.prototype.require;
  const originalFetch = globalThis.fetch;
  const cacheDir = join(process.cwd(), ".cache", "test-assets");
  const files = new Map<string, Buffer>();
  const writes: string[] = [];
  let lookups = 0;
  let oversized = false;
  Module.prototype.require = function (id: string) {
    if (id === "next/server") return { NextResponse };
    if (id === "node:fs") return { existsSync: () => false };
    if (id === "node:fs/promises") return {
      mkdir: async () => undefined,
      readFile: async (path: string) => {
        const hit = files.get(path);
        if (!hit) throw new Error("ENOENT");
        return hit;
      },
      writeFile: async (path: string) => { writes.push(path); },
    };
    if (id === "@/lib/game-assets") return { CACHE_DIR: cacheDir, UPSTREAMS: ["https://cache.example.invalid/"] };
    if (id === "@/lib/rate-limit") return { ipFromHeaders: () => "192.0.2.1" };
    if (id === "@/lib/placeholder") return { placeholderFor: () => ({ body: Buffer.from("placeholder"), type: "text/plain" }) };
    return originalRequire.call(this, id);
  };
  globalThis.fetch = async () => {
    lookups++;
    if (!oversized) return new Response("downloaded");
    const chunk = new Uint8Array(1024 * 1024);
    return new Response(new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(chunk); } }));
  };
  try {
    const { GET } = require("../src/app/cache/[...segments]/route") as typeof import("../src/app/cache/[...segments]/route");
    const request = (segments: string[]) => GET(new Request("https://game.example/cache/asset.txt"), { params: Promise.resolve({ segments }) });
    for (const segments of [["..", "secret.dat"], ["bad\0.png"], Array(9).fill("folder"), ["a".repeat(161)]]) {
      assert.equal((await request(segments)).status, 400);
    }
    assert.equal(await (await request(["document.html"])).text(), "placeholder");
    assert.equal(lookups, 0, "invalid paths/types never contact the upstream");
    files.set(join(cacheDir, "game", "cached.txt"), Buffer.from("cached"));
    assert.equal(await (await request(["cached.txt"])).text(), "cached");
    files.set(join(process.cwd(), "game-overrides", "custom.txt"), Buffer.from("override"));
    assert.equal(await (await request(["custom.txt"])).text(), "override");
    assert.equal(lookups, 0, "cached files and replacements do not spend source lookups");
    assert.equal(await (await request(["game", "fresh.txt"])).text(), "downloaded");
    assert.deepEqual(writes, [join(cacheDir, "game", "fresh.txt")]);
    oversized = true;
    assert.equal(await (await request(["game", "oversized.txt"])).text(), "placeholder");
    assert.equal(writes.length, 1, "oversized assets never reach disk");
  } finally {
    Module.prototype.require = originalRequire;
    globalThis.fetch = originalFetch;
  }
  console.log("PASS: streamed asset bounds, upstream cancellation and concurrent disk budgets");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
