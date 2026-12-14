import "server-only";

import Link from "next/link";
import { gameEvents } from "@/lib/game-db";
import { gazetteBanner, liveEvents } from "@/lib/game-events";
import { gazetteLabels } from "@/i18n/gazette";
import { GtText } from "@/components/gt-text";
import { Icon } from "@/components/icon";

type Note = { id: string; date: string; title: string; items: string[]; staffItems: string[] };

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "October 31st" (the game's own date line) or, in other languages, the locale's day and month. */
function dateLine(now: Date, locale: string): string {
  if (locale !== "en") return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(now);
  const d = now.getDate();
  const suffix = d >= 11 && d <= 13 ? "th" : d % 10 === 1 ? "st" : d % 10 === 2 ? "nd" : d % 10 === 3 ? "rd" : "th";
  return `${MONTHS_EN[now.getMonth()]} ${d}${suffix}`;
}

/**
 * THE OLDGROWTOPIA GAZETTE - the in-game gazette (RequestGazette.cpp) on the
 * website, part for part: the Newspaper icon and title, the banner, the date
 * with the event running now, the events' greetings, "What's new" with its
 * lines, the welcome text and the buttons. Only the colours are the site's.
 *
 * `notes`: the first is the latest; the others (the /news page) follow it the
 * same way, `older` folds them away (the panel card).
 */
export async function Gazette({ notes, locale, foldOlder = false }: { notes: Note[]; locale: string; foldOlder?: boolean }) {
  const l = gazetteLabels(locale);
  const events = liveEvents((await gameEvents())?.live ?? "");
  const [latest, ...older] = notes;

  return (
    <article className="gt-panel gazette" data-whats-new={latest?.id}>
      <header className="gazette-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/api/gazette-icon" alt="" width={32} height={32} className="gazette-icon" />
        <h2>The OldGrowtopia Gazette</h2>
      </header>

      {/* The banner of the first event running now - the same picture as the game's gazette (scripts/event-banners.mjs) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={gazetteBanner(events[0]?.key)} alt={events[0] ? `OldGrowtopia - ${events[0].name}` : "OldGrowtopia"} width={985} height={256} className="gazette-banner" />

      <p className="gazette-date">
        {dateLine(new Date(), locale)}:{" "}
        {events[0] && <span className="text-mythic-400">{events[0].name}</span>}
      </p>

      {events.map((e) => (
        <p key={e.key} className="gazette-text">
          <GtText text={e.greeting} />
          {/* What the event turns on in the game (lib/game-events `brings`) */}
          {e.brings && <span className="block text-sm text-ink-400">{e.brings}</span>}
        </p>
      ))}

      {latest && <NoteBlock note={latest} label={l.whatsNew} staffLabel={l.staffOnly} />}

      {older.length > 0 &&
        (foldOlder ? (
          <details className="gazette-older">
            <summary>
              {l.older}
              <Icon name="chevronDown" size={14} />
            </summary>
            {older.map((n) => <NoteBlock key={n.id} note={n} label={l.whatsNew} staffLabel={l.staffOnly} />)}
          </details>
        ) : (
          older.map((n) => <NoteBlock key={n.id} note={n} label={l.whatsNew} staffLabel={l.staffOnly} />)
        ))}

      <p className="gazette-text"><GtText text={l.welcome} /></p>
      <p className="gazette-text"><GtText text={l.site} /></p>
      <p className="gazette-text"><GtText text={l.support} /></p>

      <div className="gazette-actions">
        <Link href="/connect" className="gt-btn gt-btn-sm">
          <Icon name="door" size={14} />
          {l.connect}
        </Link>
        <Link href="/support" className="gt-btn gt-btn-blue gt-btn-sm">
          <Icon name="headset" size={14} />
          {l.supportButton}
        </Link>
      </div>
    </article>
  );
}

/** "What's new: <title>" with the small Newspaper icon, then one "- line" per change (staff-only lines marked). */
function NoteBlock({ note, label, staffLabel }: { note: Note; label: string; staffLabel: string }) {
  return (
    <section className="gazette-note" data-news={note.id}>
      <h3>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/api/gazette-icon" alt="" width={20} height={20} className="gazette-icon" />
        <span>
          {label}: {note.title}
        </span>
        <time dateTime={note.date}>{note.date.split("-").reverse().join(".")}</time>
      </h3>
      <ul>
        {note.items.map((item) => <li key={item}>- {item}</li>)}
        {note.staffItems.map((item) => (
          <li key={item} data-news-staff>
            - <b>[{staffLabel}]</b> {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
