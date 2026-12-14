"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isDeveloper, isStaff } from "@/lib/roles";
import { getT } from "@/i18n";
import { setSetting } from "@/lib/site-settings";
import { createAnnouncement, endAnnouncement, setGameEventMode, setGameMaintenance } from "@/lib/game-db";
import { GAME_EVENTS } from "@/lib/game-events";
import type { FormState } from "@/lib/actions";
import { reportEscalation } from "@/lib/security-signals";
import { MAX_REGISTRATION_LIMIT } from "@/lib/registration";

/*
 * STAFF CONTROLS (the management panel on the overview page).
 *
 * Every action asks for authority again on the server (ADMIN and founder) and
 * is written to the audit log. Those that concern the game (maintenance,
 * announcement, campaign) are written to the game database; the game server
 * applies them within 10 seconds.
 */

/** The staff controls are only rendered for staff; a player here sent a forged request. */
async function staff(action: string) {
  const user = await requireUser();
  if (!isStaff(user.role)) {
    await reportEscalation(user, action, "staff");
    throw new Error("FORBIDDEN");
  }
  return user;
}

async function audit(actorId: string, action: string, detail: string) {
  await db.adminLog.create({ data: { actorId, action, detail: detail.slice(0, 190) } });
}

function refresh() {
  revalidatePath("/panel");
  revalidatePath("/", "layout");
}

/* ---------------------------- maintenance ---------------------------- */

export async function setMaintenanceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await staff("setMaintenanceAction");
  const t = await getT();
  const on = formData.get("on") === "1";
  const message = String(formData.get("message") ?? "").trim().replace(/[|`\n\r]/g, " ").slice(0, 180);
  if (!(await setGameMaintenance(on, message))) return { error: t.staff.gameDbDown };
  await audit(user.id, "MAINTENANCE", on ? `ON ${message}` : "OFF");
  refresh();
  return { ok: on ? t.staff.maintenanceOnDone : t.staff.maintenanceOffDone };
}

/* ------------------------------- events ------------------------------- */

/** An event's switch on the Staff panel: auto (the calendar), on or off - the game follows within 10 seconds. */
export async function setEventModeAction(formData: FormData): Promise<void> {
  const user = await staff("setEventModeAction");
  const key = String(formData.get("key") ?? "");
  const mode = String(formData.get("mode") ?? "");
  const index = GAME_EVENTS.findIndex((e) => e.key === key);
  const value = mode === "on" ? 1 : mode === "off" ? 2 : mode === "auto" ? 0 : -1;
  if (index < 0 || value < 0) return;
  if (await setGameEventMode(index, value as 0 | 1 | 2, GAME_EVENTS.length)) await audit(user.id, "EVENT", `${key} ${mode}`);
  refresh();
}

/* --------------------------- announcement --------------------------- */

const DURATIONS: Record<string, number> = { "1h": 3600, "6h": 6 * 3600, "24h": 86400, "3d": 3 * 86400, "7d": 7 * 86400 };

export async function createAnnouncementAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await staff("createAnnouncementAction");
  const t = await getT();
  const text = String(formData.get("text") ?? "").trim().replace(/[|`\n\r]/g, " ").replace(/\s+/g, " ");
  const seconds = DURATIONS[String(formData.get("duration") ?? "24h")] ?? 86400;
  if (text.length < 3) return { error: t.staff.announceTooShort };
  if (text.length > 240) return { error: t.staff.announceTooLong };
  const expires = new Date(Date.now() + seconds * 1000);
  if (!(await createAnnouncement(text, user.growId, expires))) return { error: t.staff.gameDbDown };
  await audit(user.id, "ANNOUNCE", text);
  refresh();
  return { ok: t.staff.announceDone };
}

export async function endAnnouncementAction(formData: FormData): Promise<void> {
  const user = await staff("endAnnouncementAction");
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await endAnnouncement(id);
  await audit(user.id, "ANNOUNCE_END", `#${id}`);
  refresh();
}

/* --------------------------- registration --------------------------- */

/** How many GrowIDs the server takes (registration.ts). Founder only: it is a capacity decision. */
export async function setRegistrationLimitAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await staff("setRegistrationLimitAction");
  const t = await getT();
  if (!isDeveloper(user.role)) {
    await reportEscalation(user, "setRegistrationLimitAction", "founder");
    return { error: t.staffControls.registrationFounderOnly };
  }
  const raw = String(formData.get("limit") ?? "").trim();
  const limit = /^\d{1,6}$/.test(raw) ? Number(raw) : -1;
  if (limit < 0 || limit > MAX_REGISTRATION_LIMIT) return { error: t.staffControls.registrationInvalid };
  await setSetting("registration.limit", String(limit));
  await audit(user.id, "REGISTRATION_LIMIT", String(limit));
  refresh();
  revalidatePath("/register");
  return { ok: t.staffControls.registrationSaved.replace("{n}", String(limit)) };
}

/* ------------------------------- chat ------------------------------- */

export async function setChatEnabledAction(formData: FormData): Promise<void> {
  const user = await staff("setChatEnabledAction");
  const on = formData.get("on") === "1";
  await setSetting("chat.enabled", on ? "1" : "0");
  await audit(user.id, "CHAT", on ? "OPEN" : "CLOSED");
  refresh();
}

export async function clearChatAction(): Promise<void> {
  const user = await staff("clearChatAction");
  // Deleted completely: no "deleted" rows are left either, the chat starts empty
  const { count } = await db.chatMessage.deleteMany({});
  await audit(user.id, "CHAT_CLEAR", `${count} messages`);
  refresh();
}
