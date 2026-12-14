import "server-only";
import type { Pool, RowDataPacket } from "mysql2/promise";

export const SECURITY_RULE_MODES = ["enforce", "review", "off"] as const;
export type SecurityRuleMode = typeof SECURITY_RULE_MODES[number];
export type SecurityRule = {
  kind: string;
  mode: SecurityRuleMode;
  proven: number;
  description: string;
  updated_by: string;
  updated_at: number;
};

type RuleChange = { kind: string; mode: string; previousMode: string; reason: string };
type RuleActor = { growId: string; role: string };

/** The audit entry and rule change commit together; stale forms cannot overwrite a newer mode. */
export async function updateSecurityRule(pool: Pool, actor: RuleActor, change: RuleChange) {
  if (actor.role !== "DEVELOPER" && actor.role !== "FOUNDER") return "forbidden" as const;
  const isMode = (value: string) => SECURITY_RULE_MODES.includes(value as SecurityRuleMode);
  if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(change.kind) || !isMode(change.mode) || !isMode(change.previousMode)
    || change.reason.trim().length < 3 || change.reason.length > 300) return "invalid" as const;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>(
      "SELECT mode,proven FROM security_rules WHERE kind=? FOR UPDATE", [change.kind],
    );
    if (!rows.length || (change.mode === "enforce" && Number(rows[0].proven) !== 1)) {
      await connection.rollback();
      return "invalid" as const;
    }
    if (rows[0].mode !== change.previousMode) {
      await connection.rollback();
      return "conflict" as const;
    }
    if (rows[0].mode === change.mode) {
      await connection.rollback();
      return "saved" as const;
    }
    await connection.execute(
      "UPDATE security_rules SET mode=?,updated_by=?,updated_at=UNIX_TIMESTAMP() WHERE kind=?",
      [change.mode, actor.growId, change.kind],
    );
    await connection.execute(
      "INSERT INTO security_events(source,kind,critical,actor,detail,occurred_at) VALUES('site','SECURITY_RULE_CHANGE',1,?,?,UNIX_TIMESTAMP())",
      [actor.growId, `${change.kind}: ${change.previousMode} → ${change.mode}; ${change.reason.trim()}`],
    );
    await connection.commit();
    return "saved" as const;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
