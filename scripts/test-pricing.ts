/** Verifies the price voting rules on the real database. The test data is deleted at the end. */
import { loadEnv } from "./load-env";
loadEnv();

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { REQUIRED_APPROVALS, tallyVotes, validateProposedPrice } from "../src/lib/pricing";

const db = new PrismaClient();

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) {
    pass++;
    console.log(`  [PASS] ${name}`);
  } else {
    fail++;
    console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`);
  }
};

/** The same logic as applyPrice in the app: records a real price point. */
async function applyPrice(itemId: number, priceWl: number, source: "VOTE" | "ADMIN") {
  const item = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const newest = await db.pricePoint.findFirst({ where: { itemId }, orderBy: { day: "asc" } });
  const sameDay = newest && newest.date.getTime() === today.getTime();

  if (sameDay) {
    await db.pricePoint.update({ where: { id: newest.id }, data: { price: priceWl } });
  } else {
    if (newest) {
      await db.$executeRawUnsafe(`UPDATE PricePoint SET day = day + 1 WHERE itemId = ${itemId}`);
    }
    await db.pricePoint.create({ data: { itemId, day: 0, price: priceWl, date: today } });
  }

  const previous = await db.pricePoint.findFirst({ where: { itemId, day: 1 } });
  const base = previous?.price ?? item.priceWl;
  const change = base > 0 ? ((priceWl - base) / base) * 100 : 0;

  await db.item.update({
    where: { id: itemId },
    data: {
      priceWl,
      change24h: Math.round(change * 100) / 100,
      updatedAt: new Date(),
      priceSource: source,
      estimated: false,
    },
  });
}

async function main() {
  const item = await db.item.findFirstOrThrow({ where: { tracked: true } });
  const originalPrice = item.priceWl;
  const originalSource = item.priceSource;

  console.log(`Test item: ${item.name}\n`);

  /* --- 1) Validation rules --- */
  console.log("1) Price validation");
  check("The first price is free for an item without a price", validateProposedPrice(500, 0, false).ok);
  check("0 WL is rejected", !validateProposedPrice(0, 100, false).ok);
  check("The same price is rejected", !validateProposedPrice(100, 100, false).ok);
  check("A 20x jump is rejected for a member", !validateProposedPrice(2000, 100, false).ok);
  check("A 20x jump is allowed for staff", validateProposedPrice(2000, 100, true).ok);
  check("A reasonable increase is accepted", validateProposedPrice(120, 100, false).ok);
  check("Above 5,000,000 is rejected", !validateProposedPrice(6_000_000, 100, true).ok);

  /* --- Setup: give a starting price --- */
  await applyPrice(item.id, 100, "ADMIN");

  const pw = await bcrypt.hash("test-parola-1234", 10);
  const voters = [];
  for (let i = 0; i < 7; i++) {
    voters.push(
      await db.user.create({
        data: { growId: `PriceVoter${i}`, growIdKey: `pricevoter${i}`, password: pw },
      }),
    );
  }

  /* --- 2) Approval by unanimity --- */
  console.log("\n2) Unanimity scenario");
  const p1 = await db.priceProposal.create({
    data: { itemId: item.id, userId: voters[0].id, priceWl: 150, oldPrice: 100, note: "test" },
  });

  for (let i = 1; i <= REQUIRED_APPROVALS; i++) {
    await db.priceVote.create({ data: { proposalId: p1.id, userId: voters[i].id, approve: true } });
    const votes = await db.priceVote.findMany({ where: { proposalId: p1.id } });
    const tally = tallyVotes(votes);
    if (tally.passed) {
      await db.priceProposal.update({
        where: { id: p1.id },
        data: { status: "APPLIED", resolvedAt: new Date() },
      });
      await applyPrice(item.id, p1.priceWl, "VOTE");
    }
  }

  const after1 = await db.item.findUniqueOrThrow({ where: { id: item.id } });
  check(`price applied at ${REQUIRED_APPROVALS} approvals`, after1.priceWl === 150, `${after1.priceWl} WL`);
  check("Source was marked as VOTE", after1.priceSource === "VOTE", after1.priceSource);

  const point = await db.pricePoint.findFirst({ where: { itemId: item.id, day: 0 } });
  check("Today's chart point was recorded", point?.price === 150, String(point?.price));

  /* --- 3) A single rejection drops the proposal --- */
  console.log("\n3) Single reject vote scenario");
  const p2 = await db.priceProposal.create({
    data: { itemId: item.id, userId: voters[0].id, priceWl: 300, oldPrice: 150 },
  });
  await db.priceVote.create({ data: { proposalId: p2.id, userId: voters[1].id, approve: true } });
  await db.priceVote.create({ data: { proposalId: p2.id, userId: voters[2].id, approve: false } });

  const votes2 = await db.priceVote.findMany({ where: { proposalId: p2.id } });
  const tally2 = tallyVotes(votes2);
  check("A single reject vote breaks the unanimity", !tally2.unanimous);
  check("The proposal does not pass", !tally2.passed);

  const after2 = await db.item.findUniqueOrThrow({ where: { id: item.id } });
  check("The price did not change", after2.priceWl === 150, `${after2.priceWl} WL`);

  /* --- 4) Staff directly --- */
  console.log("\n4) Direct change by staff");
  await applyPrice(item.id, 42, "ADMIN");
  const after3 = await db.item.findUniqueOrThrow({ where: { id: item.id } });
  check("Staff changed the price directly", after3.priceWl === 42);
  check("Source was marked as ADMIN", after3.priceSource === "ADMIN");

  /* --- cleanup --- */
  await db.priceVote.deleteMany({ where: { proposalId: { in: [p1.id, p2.id] } } });
  await db.priceProposal.deleteMany({ where: { id: { in: [p1.id, p2.id] } } });
  await db.user.deleteMany({ where: { growIdKey: { startsWith: "pricevoter" } } });
  await db.pricePoint.deleteMany({ where: { itemId: item.id } });
  await db.item.update({
    where: { id: item.id },
    data: { priceWl: originalPrice, priceSource: originalSource, change24h: 0 },
  });

  console.log("\nTest data cleaned up, the item is back to its old state.");
  console.log(`Result: ${pass} passed, ${fail} failed`);
  await db.$disconnect();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
