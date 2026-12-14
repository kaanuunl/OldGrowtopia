import { SkPage, SkRows } from "@/components/skeleton";

/**
 * While support tickets load.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkRows count={5} />
    </SkPage>
  );
}
