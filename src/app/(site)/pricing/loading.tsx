import { SkPage, SkCards } from "@/components/skeleton";

/**
 * While the plan comparison loads.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkCards count={3} columns={3} />
    </SkPage>
  );
}
