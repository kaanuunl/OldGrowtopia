import { SkPage, SkRows } from "@/components/skeleton";

/** While account activity loads; four tables are being merged. */
export default function Loading() {
  return (
    <SkPage>
      <SkRows count={8} />
    </SkPage>
  );
}
