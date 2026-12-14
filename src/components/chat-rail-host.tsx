import { getT } from "@/i18n";
import { getCurrentUser } from "@/lib/auth";
import { ChatRail } from "@/components/chat-rail";
import { parsePrefs } from "@/lib/prefs";

/**
 * Server wrapper that feeds the chat window.
 *
 * NEVER drawn for a guest: neither the button nor the window. Server actions also
 * ask for a session separately (see chat-actions.ts) - hiding the button is
 * not protection on its own.
 */
export async function ChatRailHost() {
  const [t, user] = await Promise.all([getT(), getCurrentUser()]);
  if (!user) return null;

  // The preference is already on the session user; no separate query is needed
  const prefs = parsePrefs(user.prefs);

  return (
    <ChatRail
      locale={t.locale}
      me={{ id: user.id, role: user.role }}
      defaultOpen={prefs.chatOpen}
      labels={{
        chat: t.dock.chat,
        send: t.chat.send,
        sending: t.chat.sending,
        placeholder: t.chat.placeholder,
        empty: t.chat.empty,
        close: t.dock.close,
        open: t.dock.open,
        support: t.nav.support,
        beta: t.common.beta,
        onlineNow: t.chat.onlineNow,
        deleted: t.chat.deleted,
        delete: t.chat.delete,
        deleteConfirm: t.chat.deleteConfirm,
        rules: t.chat.rules,
        closedNotice: t.chat.closedNotice,
        closeChat: t.chat.closeChat,
        openChat: t.chat.openChat,
        clearAll: t.chat.clearAll,
        clearConfirm: t.chat.clearConfirm,
        rule1: t.chat.rule1,
        rule2: t.chat.rule2,
        rule3: t.chat.rule3,
      }}
    />
  );
}
