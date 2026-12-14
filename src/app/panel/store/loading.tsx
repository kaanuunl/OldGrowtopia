import { SkPage, SkCards } from "@/components/skeleton";

/**
 * While the token shop loads.
 *
 * Next.js shows this file while the server content is being prepared.
 */
export default function Loading() {
  return (
    <SkPage>
      <SkCards count={4} columns={2} />
    </SkPage>
  );
}
