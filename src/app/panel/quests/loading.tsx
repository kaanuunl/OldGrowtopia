import { SkPage, SkCards } from "@/components/skeleton";

/** While the quest board loads. */
export default function Loading() {
  return (
    <SkPage>
      <SkCards count={6} columns={2} />
    </SkPage>
  );
}
