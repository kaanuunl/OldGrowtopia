import { NextResponse } from "next/server";
import { gameStatus } from "@/lib/game-status";

export const dynamic = "force-dynamic";

/*
  GENERAL STATUS - only up/down and the number of players in the game.

  This endpoint needs no login (the client and the status box in the side menu use it).
  It used to give the counts of registered accounts, worlds, items and listings
  to everyone too; the details are now only on the status page that staff see.
*/
export async function GET() {
  const game = await gameStatus();

  return NextResponse.json({
    server: "OldGrowtopia",
    status: game.online ? "online" : "offline",
    game: {
      online: game.online,
      players: game.players,
    },
    updated_at: new Date().toISOString(),
  });
}
