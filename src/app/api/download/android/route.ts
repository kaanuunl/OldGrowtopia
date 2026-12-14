import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

/**
 * The OldGrowtopia Android app.
 *
 *   /api/download/android
 *
 * Android's Growtopia only trusts the phone's system certificates (libcurl reads
 * /system/etc/security/cacerts), so the certificate route other devices use cannot
 * work there without root. The app is the official Growtopia with its discovery
 * host pointed at oldgrowtopia.com (publicly trusted HTTPS), built by
 * ~/oldgrowtopia-wip/android-apk/build.sh. The file lives outside the image in
 * /opt/oldgrowtopia/shared/downloads on the VPS (mounted read-only).
 */

export const dynamic = "force-dynamic";

const APK_FILE = process.env.ANDROID_APK_FILE || "/downloads/OldGrowtopia.apk";

function headers(size: number): HeadersInit {
  return {
    "Content-Type": "application/vnd.android.package-archive",
    "Content-Disposition": 'attachment; filename="OldGrowtopia.apk"',
    "Content-Length": String(size),
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
}

function stat(): fs.Stats | null {
  try {
    const s = fs.statSync(APK_FILE);
    return s.isFile() && s.size > 0 ? s : null;
  } catch {
    return null;
  }
}

function unavailable() {
  return new NextResponse("The Android app is not available right now.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function HEAD() {
  const s = stat();
  return s ? new NextResponse(null, { status: 200, headers: headers(s.size) }) : unavailable();
}

export async function GET() {
  const s = stat();
  if (!s) return unavailable();
  const body = Readable.toWeb(fs.createReadStream(APK_FILE)) as unknown as ReadableStream<Uint8Array>;
  return new NextResponse(body, { status: 200, headers: headers(s.size) });
}
