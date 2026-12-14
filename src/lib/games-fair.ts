import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { FAIR_MESSAGE, rollFromHex } from "@/lib/games-config";

/**
 * PROVABLY FAIR rolls for the chance games.
 *
 * Each player has a seed pair: a secret server seed (only its SHA-256 is shown)
 * and a client seed the player may change. Round n uses
 *
 *     roll = first 52 bits of HMAC-SHA256(serverSeed, "clientSeed:n") / 2^52
 *
 * Rotating the pair reveals the old server seed, so every past round can be
 * recomputed and checked against the hash that was shown before it was played.
 */

export const newServerSeed = () => randomBytes(32).toString("hex");
export const newClientSeed = () => randomBytes(8).toString("hex");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function rollOf(serverSeed: string, clientSeed: string, nonce: number): number {
  return rollFromHex(createHmac("sha256", serverSeed).update(FAIR_MESSAGE(clientSeed, nonce)).digest("hex"));
}

/** A client seed the player typed: printable, 1-32 characters. */
export function cleanClientSeed(raw: string): string | null {
  const s = raw.trim();
  return /^[A-Za-z0-9_\-.]{1,32}$/.test(s) ? s : null;
}

/** The player's seed pair, created on first use. */
export async function seedOf(tx: Prisma.TransactionClient, userId: string) {
  const found = await tx.gameSeed.findUnique({ where: { userId } });
  if (found) return found;
  const serverSeed = newServerSeed();
  return tx.gameSeed.create({
    data: { userId, serverSeed, serverSeedHash: sha256(serverSeed), clientSeed: newClientSeed() },
  });
}

/**
 * Takes the next nonce exactly once (`nonce = expected` in the write): two
 * rounds sent at the same time cannot share a roll.
 */
export async function claimNonce(tx: Prisma.TransactionClient, userId: string) {
  const seed = await seedOf(tx, userId);
  const took = await tx.gameSeed.updateMany({
    where: { userId, nonce: seed.nonce, serverSeed: seed.serverSeed },
    data: { nonce: { increment: 1 } },
  });
  if (took.count !== 1) return null;
  return { ...seed, roll: rollOf(seed.serverSeed, seed.clientSeed, seed.nonce) };
}

/** New pair; the old server seed becomes visible. The client seed stays unless a new one is given. */
export async function rotateSeed(tx: Prisma.TransactionClient, userId: string, clientSeed?: string) {
  const seed = await seedOf(tx, userId);
  const serverSeed = newServerSeed();
  return tx.gameSeed.update({
    where: { userId },
    data: {
      previousServerSeed: seed.serverSeed,
      previousServerSeedHash: seed.serverSeedHash,
      previousClientSeed: seed.clientSeed,
      serverSeed,
      serverSeedHash: sha256(serverSeed),
      clientSeed: clientSeed ?? seed.clientSeed,
      nonce: 0,
    },
  });
}
