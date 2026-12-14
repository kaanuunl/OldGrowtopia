import { SkPage, SkRows } from "@/components/skeleton";

/**
 * While market listings load.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkRows count={8} />
    </SkPage>
  );
}
