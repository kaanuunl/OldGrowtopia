import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { comparePassword, getCurrentUser, logActivity } from "@/lib/auth";
import { backupFile, DOWNLOAD_PARTS, type DownloadPart } from "@/lib/backups";
import { sameOrigin } from "@/lib/consent";
import { rateLimit } from "@/lib/rate-limit";
import { isDeveloper } from "@/lib/roles";
import { reportEscalation } from "@/lib/security-signals";

/**
 * BACKUP DOWNLOAD (founder only). A backup holds every account and inventory,
 * so the founder's password is asked again, attempts are limited, and every
 * download is written to the account's activity log. Errors go back to the
 * backups page as ?dl=<reason>.
 */
function back(req: Request, reason: string) {
  return NextResponse.redirect(new URL(`/panel/admin/backups?dl=${reason}`, req.url), 303);
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  if (!isDeveloper(user.role)) {
    await reportEscalation(user, "downloadBackup", "founder");
    return new NextResponse(null, { status: 403 });
  }
  if (!rateLimit(`backup-download:${user.id}`, 5, 10 * 60_000).ok) return back(req, "limit");

  const form = await req.formData();
  const id = String(form.get("id") ?? "");
  const part = String(form.get("part") ?? "");
  if (!(await comparePassword(String(form.get("password") ?? ""), user.password))) return back(req, "password");
  const file = backupFile(id, part);
  if (!file) return back(req, "missing");

  await logActivity(user.id, `Backup downloaded: ${id} (${part})`, "SECURITY");
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(body, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Length": String(fs.statSync(file).size),
      "Content-Disposition": `attachment; filename="oldgrowtopia-${id}-${DOWNLOAD_PARTS[part as DownloadPart]}"`,
      "Cache-Control": "no-store",
    },
  });
}
