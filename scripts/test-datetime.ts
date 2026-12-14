/**
 * Verifies that date formatting changes with the language.
 *
 *   npm run test:datetime
 *
 * Every page wrote dates with a fixed "tr-TR"; a user viewing in English or
 * Indonesian saw Turkish month names. In two places no language was given at
 * all - the result then varied with the settings of the runtime environment.
 */
import { clock, dateTime, dayMonth, shortDate } from "../src/lib/datetime";
import { LOCALES } from "../src/i18n/config";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

/**
 * 15 December 2026, 09:05 - a fixed instant, in UTC so the time zone has no effect.
 *
 * December was chosen as the month: its abbreviation differs in all three
 * languages (Dec/Ara/Des), so you can see the language really changes.
 * March reads "Mar" in all three languages and did not tell them apart.
 */
const SAMPLE = new Date(Date.UTC(2026, 11, 15, 9, 5, 0));

function main() {
  console.log("Output for all languages");
  for (const locale of LOCALES) {
    const s = shortDate(SAMPLE, locale);
    const d = dayMonth(SAMPLE, locale);
    const c = clock(SAMPLE, locale);
    const dt = dateTime(SAMPLE, locale);

    check(`${locale}: short date is not empty`, s.length > 0, s);
    check(`${locale}: day+month is not empty`, d.length > 0, d);
    check(`${locale}: time is not empty`, c.length > 0, c);
    check(`${locale}: date+time contains both`, dt.length > s.length, dt);
  }

  console.log("\nLanguages really write differently");
  const months = LOCALES.map((l) => dayMonth(SAMPLE, l));
  /**
   * Chinese and Japanese produce the same format (12月15日) - this is correct
   * behaviour, not a gap. So the check is "most are different", not "all are different".
   */
  check(
    "Languages produce distinct month formats",
    new Set(months).size >= LOCALES.length - 2,
    `${new Set(months).size}/${LOCALES.length} different: ${months.join(" | ")}`,
  );

  check(
    "English, Turkish and German differ from each other",
    new Set([dayMonth(SAMPLE, "en"), dayMonth(SAMPLE, "tr"), dayMonth(SAMPLE, "de")]).size === 3,
  );

  console.log("\nFormat is as expected");
  check("English month name 'Dec'", /Dec/i.test(dayMonth(SAMPLE, "en")), dayMonth(SAMPLE, "en"));
  check("Turkish month name 'Ara'", /Ara/i.test(dayMonth(SAMPLE, "tr")), dayMonth(SAMPLE, "tr"));
  check("Indonesian month name 'Des'", /Des/i.test(dayMonth(SAMPLE, "id")), dayMonth(SAMPLE, "id"));
  check("Short date contains the year", shortDate(SAMPLE, "en").includes("2026"), shortDate(SAMPLE, "en"));
  check("Time contains a colon", clock(SAMPLE, "tr").includes(":"), clock(SAMPLE, "tr"));

  console.log("\nThe same call gives the same result");
  // The cached formatter must not return the wrong language
  const first = shortDate(SAMPLE, "en");
  shortDate(SAMPLE, "tr");
  shortDate(SAMPLE, "id");
  check("The cache does not mix up languages", shortDate(SAMPLE, "en") === first, first);

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
