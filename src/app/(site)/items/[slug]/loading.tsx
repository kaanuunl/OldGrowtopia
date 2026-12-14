import { SkPage, Sk, SkCards } from "@/components/skeleton";

/**
 * While the item detail loads. The price history holds up to 365 days of points.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <Sk h={260} r={17} />
      <SkCards count={3} columns={3} />
    </SkPage>
  );
}
