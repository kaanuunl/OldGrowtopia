import { SkPage, SkTiles, SkCards } from "@/components/skeleton";

/**
 * While the panel overview loads. World, listing, balance and activity
 * records are read at the same time.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkTiles />
      <SkCards count={2} columns={2} />
    </SkPage>
  );
}
