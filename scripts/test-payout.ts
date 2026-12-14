/**
 * Verifies the OldToken payout calculation.
 *
 *   npm run test:payout
 *
 * The money calculation cannot be wrong: the fee rate, rounding and limits are
 * tested here. The payment itself is made by hand - the system only says
 * how much is to be paid.
 */
import { EUR_PER_TOKEN } from "../src/lib/plans";
import {
  MIN_PAYOUT_TOKENS,
  PAYOUT_FEE_PERCENT,
  looksLikeAddress,
  quotePayout,
} from "../src/lib/payout-config";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

function main() {
  console.log(`Rate: 1 OldToken = ${EUR_PER_TOKEN} EUR, fee ${PAYOUT_FEE_PERCENT}%\n`);

  console.log("Basic calculation");
  const q10 = quotePayout(10, EUR_PER_TOKEN);
  check("10 OT gross 10 EUR", q10.grossEur === 10, String(q10.grossEur));
  check("Fee 2 EUR", q10.feeEur === 2, String(q10.feeEur));
  check("Net 8 EUR", q10.netEur === 8, String(q10.netEur));

  console.log("\nThe fee rate is really applied");
  for (const tokens of [2, 7, 13, 100, 999]) {
    const q = quotePayout(tokens, EUR_PER_TOKEN);
    const expected = Math.round(tokens * EUR_PER_TOKEN * (1 - PAYOUT_FEE_PERCENT / 100) * 100) / 100;
    check(`${tokens} OT -> ${q.netEur} EUR`, Math.abs(q.netEur - expected) < 0.011, `expected ${expected}`);
  }

  console.log("\nTotals are consistent");
  for (const tokens of [3, 11, 47]) {
    const q = quotePayout(tokens, EUR_PER_TOKEN);
    check(
      `${tokens} OT: net + fee = gross`,
      Math.abs(q.netEur + q.feeEur - q.grossEur) < 0.011,
      `${q.netEur} + ${q.feeEur} != ${q.grossEur}`,
    );
  }

  console.log("\nRounding to cents");
  const odd = quotePayout(3, EUR_PER_TOKEN);
  check("Net has two decimal places", Number(odd.netEur.toFixed(2)) === odd.netEur, String(odd.netEur));
  check("Fee has two decimal places", Number(odd.feeEur.toFixed(2)) === odd.feeEur, String(odd.feeEur));

  console.log("\nThe user never receives more than the gross amount");
  for (const tokens of [1, 5, 50, 5000]) {
    const q = quotePayout(tokens, EUR_PER_TOKEN);
    check(`${tokens} OT: net <= gross`, q.netEur <= q.grossEur);
  }

  console.log("\nLower limit");
  check("Minimum withdrawal is 10 OldToken", MIN_PAYOUT_TOKENS === 10, String(MIN_PAYOUT_TOKENS));
  check(
    "Net is positive at the lower limit",
    quotePayout(MIN_PAYOUT_TOKENS, EUR_PER_TOKEN).netEur > 0,
  );

  console.log("\nWallet address check");
  check("A realistic address is accepted", looksLikeAddress("TExampleWalletAddress000000000000"));
  check("A long address is accepted", looksLikeAddress("0x" + "a".repeat(40)));
  check("Short text is rejected", !looksLikeAddress("abc"));
  check("Text with spaces is rejected", !looksLikeAddress("bir iki uc dort bes alti yedi"));
  check("Empty is rejected", !looksLikeAddress(""));
  check(
    "Too long is rejected",
    !looksLikeAddress("a".repeat(200)),
  );

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
