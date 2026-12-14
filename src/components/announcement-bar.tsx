import { activeAnnouncements } from "@/lib/game-db";
import { getT } from "@/i18n";
import { Icon } from "@/components/icon";

/**
 * Announcement strip - the announcement staff publish (for the chosen duration).
 *
 * The source is the `announcements` table in the game database: the game
 * server reads the same rows and broadcasts them in the game, so both sides
 * always show the same text.
 */
export async function AnnouncementBar() {
  const [list, t] = await Promise.all([activeAnnouncements(), getT()]);
  if (list.length === 0) return null;
  return (
    <div className="border-b border-gold-400/35 bg-[#3b2a10] text-sm text-gold-300" role="status">
      <ul className="mx-auto max-w-[1800px] space-y-1 px-4 py-2 sm:px-6 xl:px-8">
        {list.map((a) => (
          <li key={a.id} className="flex items-start gap-2">
            <Icon name="bell" size={15} className="mt-0.5 shrink-0 text-gold-400" />
            <span className="min-w-0 flex-1">
              <span className="me-1.5 font-display font-semibold text-gold-400">{t.staff.announcement}</span>
              {a.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
