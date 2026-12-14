/**
 * Verifies the chance games (src/lib/games-config.ts, src/lib/games-fair.ts).
 *
 *   npm run test:games
 *
 * The tables: every slot/segment/prize exists, the return to player is what the
 * page says, payouts are whole World Locks and never above MAX_WIN. The rolls:
 * the same seeds give the same round, the browser formula matches the server's,
 * boards (mines, towers, keno) are valid, a nonce is claimed exactly once and
 * rotating reveals the old seed. Rounds in the database: several cases in one
 * transaction, the loss limit, Mines/Towers start - pick - cash out / bust and
 * two picks at once. The test removes its rows.
 */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch (see scripts/test-game-db.ts)
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { createHmac, createHash } = require("node:crypto") as typeof import("node:crypto");
const { PrismaClient } = require("@prisma/client") as typeof import("@prisma/client");
const G = require("../src/lib/games-config") as typeof import("../src/lib/games-config");
const F = require("../src/lib/games-fair") as typeof import("../src/lib/games-fair");
const P = require("../src/lib/games-play") as typeof import("../src/lib/games-play");

const db = new PrismaClient();
let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

async function main() {
  console.log("Tables");
  check("roulette strip holds 0..14 once", [...G.ROULETTE_STRIP].sort((a, b) => a - b).join(",") === Array.from({ length: 15 }, (_, i) => i).join(","));
  const rouletteRtp = (c: "RED" | "BLACK" | "GREEN") =>
    Array.from({ length: 15 }, (_, s) => (G.rouletteColor(s) === c ? G.ROULETTE_MULT[c] : 0)).reduce((a, b) => a + b, 0) / 15 / 100;
  check("roulette red/black/green RTP 93.33 %", near(rouletteRtp("RED"), 14 / 15) && near(rouletteRtp("BLACK"), 14 / 15) && near(rouletteRtp("GREEN"), 14 / 15),
    `${rouletteRtp("RED")} ${rouletteRtp("BLACK")} ${rouletteRtp("GREEN")}`);
  for (const risk of G.WHEEL_RISKS) {
    const seg = G.WHEEL_SEGMENTS[risk];
    const rtp = seg.reduce((a, b) => a + b, 0) / seg.length / 100;
    check(`wheel ${risk}: 20 segments, RTP 95 %`, seg.length === 20 && near(rtp, 0.95), `${seg.length} ${rtp}`);
  }
  const weights = G.CASE_PRIZES.reduce((a, p) => a + p.weight, 0);
  const caseRtp = G.CASE_PRIZES.reduce((a, p) => a + p.weight * p.mult, 0) / weights / 100;
  check("case weights add to 10,000", weights === 10_000, String(weights));
  check("case RTP 95.35 %", near(caseRtp, 0.9535), String(caseRtp));
  check("case prices are whole WL", G.CASES.every((c) => Number.isInteger(c.price) && c.price > 0));
  for (const [name, table] of Object.entries(G.CASE_TABLES)) {
    const w = table.reduce((a, p) => a + p.weight, 0);
    const rtp = table.reduce((a, p) => a + p.weight * p.mult, 0) / w / 100;
    check(`case table ${name}: weights 10,000, RTP 95-96 %`, w === 10_000 && rtp >= 0.95 && rtp <= 0.96, `${w} ${rtp}`);
  }
  check("every case prize is a whole number of WL", G.CASES.every((c) => G.CASE_TABLES[c.table].every((p) => (c.price * p.mult) % 100 === 0)));
  check("cases cost at most MAX_BET and pay at most MAX_WIN", G.CASES.every((c) => c.price <= G.MAX_BET && G.CASE_TABLES[c.table].every((p) => (c.price * p.mult) / 100 <= G.MAX_WIN)));

  console.log("New games");
  for (const rows of G.PLINKO_ROWS) {
    for (const risk of G.PLINKO_RISKS) {
      const t = G.PLINKO_TABLE[rows][risk];
      const rtp = t.reduce((a, m, k) => a + G.choose(rows, k) * m, 0) / 2 ** rows / 100;
      const sym = t.every((m, k) => m === t[rows - k]);
      check(`plinko ${rows} ${risk}: ${rows + 1} slots, symmetric, RTP 95.5-96.5 %`, t.length === rows + 1 && sym && rtp >= 0.955 && rtp <= 0.965, `${t.length} ${sym} ${rtp}`);
    }
    const counts = new Array(rows + 1).fill(0);
    const N = 2 ** rows;
    for (let i = 0; i < N; i++) counts[G.plinkoSlot((i + 0.5) / N, rows)]++;
    check(`plinko ${rows}: slot chances are C(rows, k) / 2^rows`, counts.every((c, k) => c === G.choose(rows, k)));
  }
  for (let k = 1; k <= G.KENO_MAX_PICKS; k++) {
    const t = G.KENO_TABLE[k];
    const total = G.choose(G.KENO_NUMBERS, G.KENO_DRAWN);
    const rtp = t.reduce((a, m, h) => a + (G.choose(k, h) * G.choose(G.KENO_NUMBERS - k, G.KENO_DRAWN - h) / total) * m, 0) / 100;
    check(`keno ${k} picks: RTP 95.5-96.6 %`, t.length === k + 1 && rtp >= 0.955 && rtp <= 0.966, `${t.length} ${rtp}`);
  }
  let remeEv = 0;
  for (let p = 0; p < 37; p++) for (let h = 0; h < 37; h++) remeEv += G.remeMult(p, h);
  check("reme: 0/19/28 are reme, RTP 97.30 %", G.remeOf(0) === 0 && G.remeOf(19) === 0 && G.remeOf(28) === 0 && G.remeOf(36) === 9 && near(remeEv / 1369 / 100, 3600 / 3700), String(remeEv / 1369 / 100));
  check("reme spins cover every pair once", (() => { const seen = new Set<number>(); for (let i = 0; i < 1369; i++) seen.add(G.remeSpins((i + 0.5) / 1369).index); return seen.size === 1369; })());
  for (const [target, over] of [[5000, false], [100, false], [9500, false], [4999, true], [9899, true], [499, true]] as [number, boolean][]) {
    const ev = (G.diceWins(target, over) / 10_000) * G.diceMult(target, over) / 100;
    check(`dice ${over ? "over" : "under"} ${target}: valid, RTP 95.9-96 %`, G.diceValid(target, over) && ev <= 0.96 && ev > 0.959, String(ev));
  }
  check("dice rejects 0 % and 100 %", !G.diceValid(0, false) && !G.diceValid(9999, true) && !G.diceValid(9999, false));
  check("dice: under t wins below t, over t wins above t", G.resolveRound({ game: "DICE", bet: 100, target: 5000, over: false }, 0.4999).payout > 0
    && G.resolveRound({ game: "DICE", bet: 100, target: 5000, over: false }, 0.5).payout === 0
    && G.resolveRound({ game: "DICE", bet: 100, target: 5000, over: true }, 0.50011).payout > 0);
  // Crash: P(point >= m) = 0.96 / m on an even grid of rolls
  const grid = 200_000;
  for (const m of [101, 200, 1000, 10000]) {
    let hits = 0;
    for (let i = 0; i < grid; i++) if (G.crashPoint((i + 0.5) / grid) >= m) hits++;
    check(`crash: P(>= ${m / 100}x) = 0.96 / ${m / 100}`, Math.abs(hits / grid - 96 / m) < 0.002, String(hits / grid));
  }
  check("crash busts at 1.00x below roll 0.04", G.crashPoint(0) === 100 && G.crashPoint(0.039) === 100 && G.crashPoint(0.5) === 192);
  check("coinflip 1.92x, sides by half", G.coinSide(0.49) === 0 && G.coinSide(0.5) === 1 && G.resolveRound({ game: "COINFLIP", bet: 100, side: "DL" }, 0.7).payout === 192);
  const keno = G.kenoDraw(0.123456789);
  check("keno draws 10 different numbers 0..39", keno.length === 10 && new Set(keno).size === 10 && keno.every((n) => n >= 0 && n < 40));
  check("keno counts hits", (() => {
    const d = G.kenoDraw(0.5);
    const miss = Array.from({ length: 40 }, (_, i) => i).find((n) => !d.includes(n))!;
    const o = G.resolveRound({ game: "KENO", bet: 10, picks: [d[0], d[1], miss] }, 0.5);
    return o.result === 2 && o.mult === G.KENO_TABLE[3][2] && o.detail?.length === 10;
  })());
  check("keno pick filter", G.kenoValid([0, 5, 39]) && !G.kenoValid([]) && !G.kenoValid([1, 1]) && !G.kenoValid([40]) && !G.kenoValid(Array.from({ length: 11 }, (_, i) => i)));
  // Combinations: every index of C(6,3) unranks to a different sorted subset
  const subsets = new Set<string>();
  for (let i = 0; i < G.choose(6, 3); i++) subsets.add(G.unrankCombination(6, 3, i).join(","));
  check("unrankCombination is a bijection (6 choose 3)", subsets.size === 20 && [...subsets].every((x) => x.split(",").map(Number).every((v, i, a) => i === 0 || v > a[i - 1])));
  for (const mines of [1, 3, 12, 24]) {
    const lay = G.minesLayout(0.777, mines);
    check(`mines ${mines}: board has ${mines} different tiles`, lay.length === mines && new Set(lay).size === mines && lay.every((t) => t >= 0 && t < 25));
  }
  check("mines 1: every tile equally likely", (() => { const c = new Array(25).fill(0); for (let i = 0; i < 2500; i++) c[G.minesLayout((i + 0.5) / 2500, 1)[0]]++; return c.every((x) => x === 100); })());
  check("mines multiplier = 0.96 x C(25,k)/C(25-m,k)", G.minesMult(3, 1) === Math.floor(96 * 25 / 22) && G.minesMult(1, 24) === 2400 && G.minesMult(24, 1) === 2400 && G.minesMult(5, 0) === 0);
  for (const level of G.TOWER_LEVEL_IDS) {
    const lay = G.towersLayout(0.31337, level);
    const { tiles, bombs } = G.TOWER_LEVELS[level];
    check(`towers ${level}: 8 floors with ${bombs} bomb(s) of ${tiles}`, lay.length === 8 && lay.every((f) => f.length === bombs && new Set(f).size === bombs && f.every((t) => t >= 0 && t < tiles)));
  }
  check("towers multiplier = 0.96 x (tiles/safe)^floors", G.towersMult("HARD", 1) === 192 && G.towersMult("HARD", 8) === 24576 && G.towersMult("EASY", 3) === Math.floor(96 * 64 / 27 + 1e-9));
  // The max bet keeps every instant round under MAX_WIN
  const samples: import("../src/lib/games-config").RoundInput[] = [
    { game: "PLINKO", bet: 1, rows: 16, risk: "HIGH" }, { game: "KENO", bet: 1, picks: Array.from({ length: 10 }, (_, i) => i) },
    { game: "CRASH", bet: 1, target: G.CRASH_MAX_TARGET }, { game: "LIMBO", bet: 1, target: 12345 }, { game: "DICE", bet: 1, target: 100, over: false },
    { game: "ROULETTE", bet: 1, color: "GREEN" }, { game: "WHEEL", bet: 1, risk: "HIGH" }, { game: "REME", bet: 1 }, { game: "COINFLIP", bet: 1, side: "WL" },
  ];
  check("max bet x top multiplier never exceeds MAX_WIN", samples.every((i) => G.maxBetFor(G.topMultOf(i)) * G.topMultOf(i) / 100 <= G.MAX_WIN), samples.map((i) => `${i.game}:${G.maxBetFor(G.topMultOf(i))}`).join(" "));
  check("plinko 16 high max bet is 1,000 WL", G.maxBetFor(G.topMultOf(samples[0])) === 1000);
  check("payouts are capped at MAX_WIN", G.payoutOf(10_000, 1_000_000) === G.MAX_WIN);
  for (const input of samples) {
    const a = G.resolveRound(input, 0.4242);
    const b = G.resolveRound(input, 0.4242);
    check(`${input.game}: same roll, same round; whole WL`, JSON.stringify(a) === JSON.stringify(b) && Number.isInteger(a.payout) && a.payout >= 0);
  }

  console.log("Roll mapping");
  const edges = [0, 1e-12, 0.5, 0.999999, 1 - 2 ** -52];
  check("slots stay in 0..14", edges.every((r) => { const s = G.rouletteSlot(r); return s >= 0 && s <= 14; }));
  check("segments stay in 0..19", edges.every((r) => { const s = G.wheelSegment(r); return s >= 0 && s <= 19; }));
  check("prize index stays in range", edges.every((r) => { const i = G.casePrizeIndex(r); return i >= 0 && i < G.CASE_PRIZES.length; }));
  check("ticket 0 -> first prize, 9,999 -> mythic", G.casePrizeIndex(0) === 0 && G.casePrizeIndex(0.99995) === G.CASE_PRIZES.length - 1);
  // Exhaustive case tickets: the mapping reproduces the weights exactly
  const counts = new Array(G.CASE_PRIZES.length).fill(0);
  for (let t = 0; t < 10_000; t++) counts[G.casePrizeIndex((t + 0.5) / 10_000)]++;
  check("case tickets follow the weights", counts.every((c, i) => c === G.CASE_PRIZES[i].weight), counts.join(","));
  const r1 = G.resolveRound({ game: "ROULETTE", bet: 7, color: "RED" }, 0.01);
  check("payouts are floor(bet x mult)", r1.payout === Math.floor((7 * r1.mult) / 100) && Number.isInteger(r1.payout));
  const c1 = G.resolveRound({ game: "CASE", caseId: "dirt" }, 0);
  check("a case round stakes the case price", c1.bet === 20 && c1.payout === 2);
  const c2 = G.resolveRound({ game: "CASE", caseId: "phoenix" }, 0.99999);
  check("a case uses its own table (phoenix: risky, 200x top)", c2.bet === 5000 && c2.result === 7 && c2.payout === 1_000_000);
  const w1 = G.resolveRound({ game: "WHEEL", bet: 100, risk: "HIGH" }, 0);
  check("wheel HIGH segment 0 pays 19x", w1.result === 0 && w1.payout === 1900);

  console.log("Provably fair");
  const server = "a".repeat(64);
  const hex = createHmac("sha256", server).update("client:3").digest("hex");
  check("roll = first 52 bits of the HMAC", near(F.rollOf(server, "client", 3), parseInt(hex.slice(0, 13), 16) / 2 ** 52));
  check("same seeds, same roll", F.rollOf(server, "client", 3) === F.rollOf(server, "client", 3));
  check("next nonce, other roll", F.rollOf(server, "client", 3) !== F.rollOf(server, "client", 4));
  check("sha256 helper", F.sha256("x") === createHash("sha256").update("x").digest("hex"));
  check("client seed filter", F.cleanClientSeed(" ab_c-1.2 ") === "ab_c-1.2" && F.cleanClientSeed("") === null && F.cleanClientSeed("a b") === null && F.cleanClientSeed("x".repeat(33)) === null);

  console.log("Seeds in the database");
  const growId = `Games${Date.now().toString(36).slice(-6)}`;
  const user = await db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), password: "x" } });
  try {
    const first = await db.$transaction((tx) => F.claimNonce(tx, user.id));
    check("first round uses nonce 0", first?.nonce === 0);
    check("the roll comes from the stored seed", !!first && first.roll === F.rollOf(first.serverSeed, first.clientSeed, 0));
    check("the stored hash matches the seed", !!first && first.serverSeedHash === F.sha256(first.serverSeed));
    const both = await Promise.all([
      db.$transaction((tx) => F.claimNonce(tx, user.id)).catch(() => null),
      db.$transaction((tx) => F.claimNonce(tx, user.id)).catch(() => null),
    ]);
    const nonces = both.filter(Boolean).map((b) => b!.nonce).sort();
    check("parallel rounds never share a nonce", new Set(nonces).size === nonces.length, nonces.join(","));
    const before = await db.gameSeed.findUnique({ where: { userId: user.id } });
    await db.$transaction((tx) => F.rotateSeed(tx, user.id, "mine"));
    const after = await db.gameSeed.findUnique({ where: { userId: user.id } });
    check("rotating reveals the old server seed", after?.previousServerSeed === before?.serverSeed && after?.previousServerSeedHash === before?.serverSeedHash);
    check("rotating starts a new pair at nonce 0", !!after && after.serverSeed !== before?.serverSeed && after.nonce === 0 && after.clientSeed === "mine");

    console.log("Rounds in the database");
    await db.user.update({ where: { id: user.id }, data: { worldLocks: 100_000 } });
    const balance = async () => (await db.user.findUnique({ where: { id: user.id }, select: { worldLocks: true } }))!.worldLocks;
    const three = await P.playInstant(user.id, user.growId, [1, 2, 3].map(() => ({ game: "CASE" as const, caseId: "farmer" as const })), 1_000_000);
    const paid3 = three.ok ? three.value.rounds.reduce((a, r) => a + r.outcome.payout, 0) : -1;
    check("three cases in one transaction: three nonces, stake 300", three.ok && three.value.rounds.map((r) => r.nonce).join(",") === "0,1,2" && three.value.balance === 100_000 - 300 + paid3);
    const limited = await P.playInstant(user.id, user.growId, [{ game: "DICE", bet: 5000, target: 5000, over: false }], -1_000_000_000).catch((e) => e);
    check("the daily loss limit stops a round", limited instanceof P.LimitAbort);
    const poor = await P.playInstant(user.id, user.growId, [{ game: "COINFLIP", bet: 9_999_999, side: "WL" }], 100_000_000);
    check("not enough WL: nothing played", !poor.ok && poor.reason === "insufficient");

    // Mines: start, two safe picks, cash out
    const b0 = await balance();
    const started = await P.startStep(user.id, user.growId, { game: "MINES", bet: 100, mines: 3 }, 1_000_000);
    check("mines start takes the stake and hides the board", started.ok && started.value.view.status === "ACTIVE" && started.value.view.board === null && started.value.balance === b0 - 100);
    const second = await P.startStep(user.id, user.growId, { game: "TOWERS", bet: 10, level: "EASY" }, 1_000_000).catch((e) => e);
    check("one open step round at a time", second instanceof P.StepAbort && second.why === "active");
    const id = started.ok ? started.value.view.id : "";
    const row = await db.gameRound.findUnique({ where: { id } });
    const board = (JSON.parse(row!.state) as { board: number[] }).board;
    check("the board matches the round's roll", JSON.stringify(board) === JSON.stringify(G.minesLayout(F.rollOf((await db.gameSeed.findUnique({ where: { userId: user.id } }))!.serverSeed, row!.clientSeed, row!.nonce), 3)));
    const safe = Array.from({ length: 25 }, (_, i) => i).filter((t) => !board.includes(t));
    const early = await P.cashOutStep(user.id, id).catch((e) => e);
    check("no cash out before the first gem", early instanceof P.StepAbort && early.why === "early");
    const p1 = await P.pickStep(user.id, id, safe[0]);
    // two clicks at once on the next tile: one counts
    const both2 = await Promise.all([P.pickStep(user.id, id, safe[1]).catch((e) => e), P.pickStep(user.id, id, safe[1]).catch((e) => e)]);
    const okPicks = both2.filter((r) => r && r.ok).length;
    check("a safe pick raises the multiplier", p1.ok && p1.value.view.mult === G.minesMult(3, 1) && !p1.value.hit);
    check("two picks at once: only one counts", okPicks === 1, both2.map((r) => (r && r.ok ? "ok" : r?.why ?? r?.reason ?? String(r))).join(","));
    const repeat = await P.pickStep(user.id, id, safe[0]).catch((e) => e);
    check("a tile cannot be picked twice", repeat instanceof P.StepAbort && repeat.why === "picked");
    const cashed = await P.cashOutStep(user.id, id);
    const want = Math.floor((100 * G.minesMult(3, 2)) / 100);
    check("cash out pays bet x multiplier and shows the board", cashed.ok && cashed.value.view.payout === want && cashed.value.view.status === "DONE" && JSON.stringify(cashed.value.view.board) === JSON.stringify(board) && cashed.value.balance === b0 - 100 + want);
    const after2 = await P.pickStep(user.id, id, safe[3]).catch((e) => e);
    check("a finished round takes no more picks", after2 instanceof P.StepAbort && after2.why === "none");

    // Towers: bust on a bomb
    const t = await P.startStep(user.id, user.growId, { game: "TOWERS", bet: 50, level: "HARD" }, 1_000_000);
    const tid = t.ok ? t.value.view.id : "";
    const tBoard = (JSON.parse((await db.gameRound.findUnique({ where: { id: tid } }))!.state) as { board: number[][] }).board;
    const up = await P.pickStep(user.id, tid, 1 - tBoard[0][0]);
    const boom = await P.pickStep(user.id, tid, tBoard[1][0]);
    check("towers: safe floor climbs, a bomb ends the round with nothing", up.ok && up.value.view.picks.length === 1 && boom.ok && boom.value.hit && boom.value.view.busted && boom.value.view.payout === 0 && boom.value.view.status === "DONE");
    const doneRow = await db.gameRound.findUnique({ where: { id: tid } });
    check("the busted round keeps its safe floors as the result", doneRow?.result === 1 && doneRow?.payout === 0);
    check("no open round left", !(await P.hasActiveStep(user.id)));
  } finally {
    await db.user.delete({ where: { id: user.id } }).catch(() => {});
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await db.$disconnect();
  if (fail) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
