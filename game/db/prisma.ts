import "../env";
import { PrismaClient } from "@prisma/client";

/**
 * Prisma client of the game process.
 *
 * The site keeps its own client in `src/lib/db.ts`; the game is a separate
 * Node process and cannot share it. Two processes write to the same SQLite
 * file - without WAL mode the second writer would get "database is
 * locked".
 */
export const prisma = new PrismaClient({
  log: process.env.GAME_LOG_LEVEL === "debug" ? ["warn", "error"] : ["error"],
});

/**
 * Prepares SQLite for concurrent reads/writes.
 *
 * Run with `$queryRawUnsafe`, not `$executeRawUnsafe`: PRAGMA commands
 * RETURN a value ("Execute returned results, which is not allowed in
 * SQLite") and the execute path treats that as an error.
 */
export async function preparePrisma() {
  await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;").catch(() => undefined);
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000;").catch(() => undefined);
}
