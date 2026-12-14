import { SkPage, SkCards } from "@/components/skeleton";

/** While the games page loads. */
export default function Loading() {
  return (
    <SkPage>
      <SkCards count={3} columns={1} />
    </SkPage>
  );
}
