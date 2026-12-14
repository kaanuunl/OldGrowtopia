import { SkPage, SkRows } from "@/components/skeleton";

/** While notifications load. */
export default function Loading() {
  return (
    <SkPage>
      <SkRows count={6} />
    </SkPage>
  );
}
