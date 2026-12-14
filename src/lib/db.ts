import { PrismaClient, type Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// SQLite has one writer. A single pooled connection also prevents Prisma's
// Windows pool from starving interactive transactions when concurrent writes
// exceed the CPU count. Keep any other datasource URL options intact.
const databaseUrl = process.env.DATABASE_URL;
const sqliteDatasource: Pick<Prisma.PrismaClientOptions, "datasources"> = (() => {
  if (!databaseUrl?.startsWith("file:")) return {};
  const query = databaseUrl.indexOf("?");
  const file = query < 0 ? databaseUrl : databaseUrl.slice(0, query);
  const options = new URLSearchParams(query < 0 ? "" : databaseUrl.slice(query + 1));
  options.set("connection_limit", "1");
  return { datasources: { db: { url: `${file}?${options}` } } };
})();

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...sqliteDatasource,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

/**
 * SQLite speed settings (one-time).
 *  - WAL: reads and writes do not block each other
 *  - synchronous NORMAL: does not wait for fsync on every write
 *  - cache_size: ~64 MB page cache
 *  - temp_store MEMORY: temporary tables in memory
 */
const globalForPragma = globalThis as unknown as { pragmaDone?: boolean; pragmaReady?: Promise<void> };
// There is no database during the build (`next build`); trying would print a bogus error to the log.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
if (!globalForPragma.pragmaDone && !isBuild) {
  globalForPragma.pragmaDone = true;
  globalForPragma.pragmaReady = (async () => {
    // PRAGMA can return a result, so queryRaw is used
    const pragmas = [
      "PRAGMA journal_mode = WAL",
      "PRAGMA synchronous = NORMAL",
      "PRAGMA cache_size = -64000",
      "PRAGMA temp_store = MEMORY",
      "PRAGMA mmap_size = 268435456",
    ];
    for (const p of pragmas) {
      try {
        await db.$queryRawUnsafe(p);
      } catch {
        // if not supported, skip silently
      }
    }
  })();
}

// Short-lived consumers must wait for configuration before disconnecting.
export const dbReady = globalForPragma.pragmaReady ?? Promise.resolve();
