import { SkPage, Sk, SkRows } from "@/components/skeleton";

/**
 * While the cart loads.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkRows count={3} />
      <Sk h={180} r={17} />
    </SkPage>
  );
}
