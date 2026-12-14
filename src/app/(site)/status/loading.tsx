import { SkPage, SkTiles, Sk } from "@/components/skeleton";

/**
 * While the server status loads. Database latency and the heartbeat are
 * actually measured, so it does not return instantly.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkTiles />
      <Sk h={200} r={17} />
    </SkPage>
  );
}
