import { PlayerDB } from "./Player";
import { WorldDB } from "./World";
import { prisma } from "./prisma";

/**
 * Database layer of the game server.
 *
 * GrowServer uses drizzle + PostgreSQL here. In our case the site already
 * runs on Prisma + SQLite, and the player, world, balance and notification
 * records are SHARED WITH THE SITE - opening a separate database would have
 * meant the two sides seeing the same player through two different records.
 *
 * The exposed surface was kept the same as GrowServer's (`players`,
 * `worlds`), so the rest of the ported source code works unchanged.
 */
export class Database {
  public db = prisma;
  public players = new PlayerDB(prisma);
  public worlds = new WorldDB(prisma);

  /** Closes the connection (when the server shuts down). */
  public async close() {
    await prisma.$disconnect().catch(() => undefined);
  }
}

export { prisma };
export * from "./Player";
export * from "./World";
