import { SkPage, SkRows } from "@/components/skeleton";

/**
 * While the item catalogue loads. Search, sort and pagination run over
 * 16,147 records; this query can take seconds.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage wide>
      <SkRows count={10} />
    </SkPage>
  );
}
