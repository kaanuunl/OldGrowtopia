import { discordCodeAction, discordUnlinkAction } from "@/lib/settings-actions";
import { activeLinkCode } from "@/lib/discord-link";
import { ActionForm, SubmitButton } from "@/components/form";
import { getT } from "@/i18n";

/**
 * Settings > Discord: link the Discord account with a code typed into the
 * bot's /link (src/lib/discord-link.ts); the bot then gives the rank and
 * supporter roles. Linked: the Discord name and an Unlink button.
 */
export async function DiscordSettings({ user }: { user: { id: string; discordId: string | null; discordTag: string | null } }) {
  const t = await getT();
  const code = user.discordId ? null : await activeLinkCode(user.id);
  return (
    <section className="gt-panel p-6" data-discord={user.discordId ? "linked" : "unlinked"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="gt-h2">{t.settings.discordTitle}</h2>
        <span className={`chip ${user.discordId ? "border-gem-400/30 bg-gem-400/10 text-gem-400" : "border-white/10 text-ink-500"}`}>
          {user.discordId ? t.settings.discordLinkedChip : t.settings.discordNotLinked}
        </span>
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-400">{t.settings.discordBody}</p>
      {user.discordId ? (
        <>
          <p className="mt-4 text-sm text-ink-300">{t.x("settings.discordLinked", { tag: user.discordTag ?? user.discordId })}</p>
          <ActionForm action={discordUnlinkAction} className="mt-4">
            <SubmitButton className="btn btn-sm" pendingLabel="...">{t.settings.discordUnlink}</SubmitButton>
          </ActionForm>
        </>
      ) : (
        <>
          {code && (
            <div className="mt-4 rounded-lg border border-white/10 bg-night-900/60 px-4 py-3" data-discord-code={code.code}>
              <p className="text-xs text-ink-500">{t.settings.discordCodeLabel}</p>
              <p className="mt-1 font-mono text-2xl font-bold tracking-[0.25em] text-gold-300 select-all">{code.code}</p>
              <p className="mt-2 text-sm text-ink-400">{t.x("settings.discordCodeHint", { code: code.code })}</p>
            </div>
          )}
          <ActionForm action={discordCodeAction} className="mt-4">
            <SubmitButton className="btn btn-sm btn-primary" pendingLabel="...">{code ? t.settings.discordNewCode : t.settings.discordGetCode}</SubmitButton>
          </ActionForm>
        </>
      )}
    </section>
  );
}
