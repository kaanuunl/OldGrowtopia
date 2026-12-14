import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { isStaff } from "@/lib/roles";
import { UPDATES, noteFor } from "@/lib/updates";
import { Gazette } from "@/components/gazette";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.news.title, description: t.news.subtitle };
}

/**
 * NEWS - the in-game gazette (/news in the game) on the website: every
 * update, newest first (src/lib/updates.ts). Staff see the staff-only lines
 * too, players never do.
 */
export default async function NewsPage() {
  const [t, user] = await Promise.all([getT(), getCurrentUser()]);
  const staff = isStaff(user?.role);
  const notes = UPDATES.map((u) => noteFor(u, t.locale, staff));

  return (
    <div className="max-w-3xl">
      <Gazette notes={notes} locale={t.locale} />
    </div>
  );
}
