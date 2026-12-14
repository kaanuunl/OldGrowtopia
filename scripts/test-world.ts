import { gzipSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";
import { WorldDB } from "../game/db/World";

/**
 * The format of the world record.
 *
 * The client was stuck on the "Entering the world..." screen:
 *
 *     Block count mismatch! Expected: 6000, Got: undefined
 *     TypeError: this.data.blocks is not iterable
 *
 * The cause was records written before the port. The old game code stored
 * the world as a single object:
 *
 *     {"width":100,"height":60,"tiles":[{"fg":0,"bg":0}],"drops":{...}}
 *
 * The new GrowServer-based code expects a tile ARRAY directly and reads
 * x / y / flags from every tile. This test shows that both formats can be
 * read and that the conversion is LOSSLESS.
 */

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    pass++;
    console.log(`  [PASS] ${name}`);
  } else {
    fail++;
    console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

const db = new PrismaClient();
const worlds = new WorldDB(db);

/** Test worlds must not mix into the real data. */
const NAMES = ["ZZTESTESKIBICIM", "ZZTESTYENIBICIM", "ZZTESTBOZUK"];

function legacyTiles(width: number, height: number) {
  const tiles: { fg: number; bg: number; door?: { label: string } }[] = [];
  for (let i = 0; i < width * height; i++) {
    const y = Math.floor(i / width);
    tiles.push({ fg: y >= 24 ? 2 : 0, bg: y >= 24 ? 14 : 0 });
  }
  tiles[500] = { fg: 6, bg: 0, door: { label: "EXIT" } };
  return { width, height, tiles, drops: { items: [], nextUid: 1 } };
}

async function seed(name: string, payload: unknown, width = 100, height = 60) {
  await db.world.deleteMany({ where: { name } });
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const gz = gzipSync(json);
  const bytes = new Uint8Array(new ArrayBuffer(gz.byteLength));
  bytes.set(gz);
  await db.world.create({
    data: { name, width, height, tiles: bytes, dropped: JSON.stringify({ uid: 0, items: [] }) },
  });
}

async function main() {
  try {
    console.log("Old format (tiles inside an object)");
    {
      await seed(NAMES[0], legacyTiles(100, 60));
      const row = await worlds.get(NAMES[0]);
      const blocks = JSON.parse(row?.blocks ?? "null");

      check("read as an array", Array.isArray(blocks));
      check("tile count is complete", blocks?.length === 6000, `${blocks?.length}`);
      check("x was computed", blocks?.[101]?.x === 1);
      check("y was computed", blocks?.[101]?.y === 1);
      check("flags were added", blocks?.[0]?.flags === 0);

      /*
        Most important: nothing the player built may be lost.
        The conversion only adds the missing fields.
      */
      const filled = blocks.filter((b: { fg: number }) => b.fg !== 0).length;
      check("filled tiles were preserved", filled > 3000, `${filled} tiles`);
      check("door was preserved", blocks[500]?.door?.label === "EXIT");
      check("the door tile's fg was preserved", blocks[500]?.fg === 6);
    }

    console.log("\nCurrent format (direct array)");
    {
      const modern = Array.from({ length: 6000 }, (_, i) => ({
        x: i % 100,
        y: Math.floor(i / 100),
        fg: i === 42 ? 8 : 0,
        bg: 0,
        flags: 0,
      }));
      await seed(NAMES[1], modern);
      const row = await worlds.get(NAMES[1]);
      const blocks = JSON.parse(row?.blocks ?? "null");

      check("read as is", blocks?.length === 6000);
      check("values were not corrupted", blocks?.[42]?.fg === 8);
      check("coordinates were not corrupted", blocks?.[5999]?.x === 99 && blocks?.[5999]?.y === 59);
    }

    console.log("\nUnrecognized format");
    {
      /*
        A corrupt record does NOT crash. An empty array is returned;
        `World.repairBlocks` sees it and completes the missing part with
        empty tiles, so the client always gets exactly `width * height`
        tiles.
      */
      await seed(NAMES[2], { boyle: "bir sey yok" });
      const row = await worlds.get(NAMES[2]);
      const blocks = JSON.parse(row?.blocks ?? "null");
      check("returns an empty array without crashing", Array.isArray(blocks) && blocks.length === 0);
    }

    console.log("\nReal worlds can be read");
    {
      const all = await db.world.findMany({ select: { name: true, width: true, height: true } });
      const real = all.filter((w) => !NAMES.includes(w.name));

      if (real.length === 0) {
        console.log("  (no saved world - skipped)");
      }

      for (const world of real) {
        const row = await worlds.get(world.name);
        const blocks = JSON.parse(row?.blocks ?? "null");
        const expected = world.width * world.height;
        check(
          `${world.name}: ${expected} tiles read`,
          Array.isArray(blocks) && blocks.length === expected,
          `${Array.isArray(blocks) ? blocks.length : typeof blocks}`,
        );
      }
    }
  } finally {
    await db.world.deleteMany({ where: { name: { in: NAMES } } });
    console.log("\n(test worlds deleted)");
    await db.$disconnect();
  }

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
