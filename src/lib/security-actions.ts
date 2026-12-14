"use server";
import { revalidatePath } from "next/cache";
import type { RowDataPacket } from "mysql2/promise";
import { requireUser } from "./auth";
import { isDeveloper, isStaff } from "./roles";
import { gamePool } from "./game-db";
import { getT } from "@/i18n";
import { operationLabels } from "@/i18n/operations";
import type { FormState } from "./actions";
import { describe, reportEscalation, reportForged } from "./security-signals";
import { updateSecurityRule } from "./security-rules";
import { BREACH_KINDS } from "./ops-center";

async function context() { return { user: await requireUser(), l: operationLabels((await getT()).locale) }; }
function refresh() { revalidatePath("/panel/admin", "layout"); }

export async function setSecurityRuleAction(_: FormState, data: FormData): Promise<FormState> {
  const { user, l } = await context();
  if (!isDeveloper(user.role)) {
    await reportEscalation(user, "setSecurityRuleAction", "founder");
    return { error: l.forbidden };
  }
  try {
    const result = await updateSecurityRule(gamePool(), user, {
      kind: String(data.get("kind") ?? ""), mode: String(data.get("mode") ?? ""),
      previousMode: String(data.get("previousMode") ?? ""), reason: String(data.get("reason") ?? "").trim(),
    });
    if (result !== "saved") return { error: result === "conflict" ? l.ruleConflict : l.invalid };
  } catch { return { error: l.unavailable }; }
  refresh();
  return { ok: l.saved };
}

export async function reviewSecurityAction(_: FormState, data: FormData): Promise<FormState> {
  const {user,l} = await context();
  if (!isStaff(user.role)) { await reportEscalation(user, "reviewSecurityAction", "staff"); return {error:l.forbidden}; }
  const id=String(data.get("id")??""), status=String(data.get("status")??"");
  const note=String(data.get("note")??"").trim();
  if (!/^\d{1,20}$/.test(id) || !["OPEN","RESOLVED","DISMISSED"].includes(status) || note.length<3 || note.length>300) return {error:l.invalid};
  let connection;
  try {
    connection=await gamePool().getConnection(); await connection.beginTransaction();
    const [rows]=await connection.query<RowDataPacket[]>("SELECT id,source,kind,critical FROM security_events WHERE id=? FOR UPDATE",[id]);
    const row=rows[0];
    const founder=isDeveloper(user.role);
    // VPS/system findings are the founder's; possible breaches are critical but the founder closes them after checking
    const infra=row && (row.source==="vps" || row.source==="system");
    const breach=row && (BREACH_KINDS as readonly string[]).includes(String(row.kind));
    if (!row || (infra && !founder) || (Number(row.critical)===1 && !(founder && breach))) {await connection.rollback(); return {error:l.invalid};}
    await connection.execute("UPDATE security_events SET status=?,reviewer=?,review_note=?,reviewed_at=UNIX_TIMESTAMP() WHERE id=?",[status,user.growId,note,id]);
    await connection.execute("INSERT INTO security_events(source,kind,critical,actor,detail,occurred_at) VALUES('site','SECURITY_REVIEW',1,?,?,UNIX_TIMESTAMP())",[user.growId,`#${id} ${status}: ${note}`]);
    await connection.commit();
  } catch { await connection?.rollback(); return {error:l.unavailable}; }
  finally {connection?.release();}
  refresh(); return {ok:l.reviewed};
}

export async function setSecurityControlAction(_: FormState, data: FormData): Promise<FormState> {
  const {user,l} = await context();
  // The settings panel is only rendered for the founder
  if (!isDeveloper(user.role)) { await reportEscalation(user, "setSecurityControlAction", "founder"); return {error:l.forbidden}; }
  const threshold=Number(data.get("threshold")), window=Number(data.get("window")), hours=Number(data.get("hours"));
  if (![threshold,window,hours].every(Number.isInteger) || threshold<3 || threshold>20 || window<60 || window>3600 || hours<1 || hours>168) {
    // Number inputs with min/max cannot send these; a blank field arrives as 0 and is a plain mistake
    if ([threshold,window,hours].some((n) => !Number.isFinite(n) || !Number.isInteger(n) || n < 0)) {
      await reportForged(user, "setSecurityControlAction", `values ${describe(`${data.get("threshold")}/${data.get("window")}/${data.get("hours")}`)}`);
    }
    return {error:l.invalid};
  }
  const enabled=data.get("enabled")==="on"?1:0, autoBan=data.get("autoBan")==="on"?1:0;
  let connection;
  try {
    connection=await gamePool().getConnection(); await connection.beginTransaction();
    await connection.execute("UPDATE security_control SET enabled=?,auto_ban=?,threshold=?,window_seconds=?,ban_seconds=? WHERE id=1",[enabled,autoBan,threshold,window,hours*3600]);
    await connection.execute("INSERT INTO security_events(source,kind,critical,actor,detail,occurred_at) VALUES('site','SECURITY_SETTINGS',1,?,?,UNIX_TIMESTAMP())",[user.growId,`enabled=${enabled}; auto_ban=${autoBan}; threshold=${threshold}; window=${window}s; duration=${hours}h`]);
    await connection.commit();
  } catch {await connection?.rollback(); return {error:l.unavailable};}
  finally {connection?.release();}
  refresh(); return {ok:l.saved};
}
