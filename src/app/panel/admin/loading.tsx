import { SkPage, SkTiles, SkRows } from "@/components/skeleton";

/**
 * While the management panel loads. Users, the audit log and pending
 * requests are fetched together.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkTiles />
      <SkRows count={6} />
    </SkPage>
  );
}
