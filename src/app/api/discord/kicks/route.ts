import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { botAuthorized } from "@/lib/discord-link";

export const dynamic = "force-dynamic";

/** Discord kicks asked for on the website that the bot still has to carry out (GET), and one carried out (POST {id}). Bot only (x-bot-secret). */
export async function GET(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const kicks = await db.discordKick.findMany({ where: { doneAt: null }, orderBy: { id: "asc" }, take: 20, select: { id: true, discordId: true, growId: true, reason: true } });
  return NextResponse.json({ kicks });
}

export async function POST(req: Request) {
  if (!botAuthorized(req)) return new NextResponse(null, { status: 404 });
  const b = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof b?.id === "number" && Number.isInteger(b.id) ? b.id : 0;
  if (!id) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  const done = await db.discordKick.updateMany({ where: { id, doneAt: null }, data: { doneAt: new Date() } });
  return NextResponse.json({ ok: done.count === 1 });
}
