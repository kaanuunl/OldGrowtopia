/**
 * Loading skeletons.
 *
 * Next.js shows the `loading.tsx` file of each route segment while the server
 * content is being prepared. On heavy pages (the 16,147-item catalogue,
 * market, panel overview) this wait can take seconds and the screen used to
 * stay completely blank for that time.
 *
 * A SKELETON is used instead of a spinning wheel: it draws the layout of the
 * coming content in advance, so the elements do not jump around when the page
 * loads and the wait feels shorter.
 */

/** A single grey block. */
export function Sk({
  w = "100%",
  h = 16,
  r,
  className = "",
}: {
  w?: number | string;
  h?: number | string;
  /** Corner radius; 8px if not given. */
  r?: number | string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`sk block ${className}`}
      style={{ width: w, height: h, borderRadius: r }}
    />
  );
}

/** Page heading: kicker + title + description. */
export function SkHeading({ wide = false }: { wide?: boolean }) {
  return (
    <div className="space-y-3">
      <Sk w={110} h={11} />
      <Sk w={wide ? 380 : 260} h={30} />
      <Sk w={wide ? 520 : 340} h={13} />
    </div>
  );
}

/** Card grid. */
export function SkCards({ count = 6, columns = 3 }: { count?: number; columns?: number }) {
  return (
    <div
      className="grid gap-4"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card space-y-3 p-6">
          <Sk w={44} h={44} r={12} />
          <Sk w="70%" h={15} />
          <Sk h={12} />
          <Sk w="85%" h={12} />
        </div>
      ))}
    </div>
  );
}

/** Row list - for the item and market tables. */
export function SkRows({ count = 8 }: { count?: number }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-[color:var(--color-line)] px-4 py-3">
        <Sk w={140} h={10} />
      </div>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-[color:var(--color-line)] px-4 py-3 last:border-0"
        >
          <Sk w={38} h={38} r={10} className="shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Sk w={`${45 + ((i * 13) % 35)}%`} h={12} />
            <Sk w={70} h={9} />
          </div>
          <Sk w={64} h={12} className="hidden sm:block" />
          <Sk w={52} h={20} r={6} />
        </div>
      ))}
    </div>
  );
}

/** Summary tiles (the numbers at the top of the panel). */
export function SkTiles({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card space-y-3 p-5">
          <Sk w={80} h={10} />
          <Sk w={60} h={26} />
        </div>
      ))}
    </div>
  );
}

/**
 * The default skeleton that fills the whole page.
 *
 * It also puts a progress line under the top bar: it shows in the first
 * second that navigation has started.
 */
export function SkPage({
  children,
  wide = false,
  label = "Loading",
}: {
  children?: React.ReactNode;
  wide?: boolean;
  /**
   * Screen reader label.
   *
   * Because the skeleton is drawn inside `loading.tsx` and sometimes on the
   * client, it cannot reach the dictionary directly; if the page can supply it,
   * it does, otherwise the counterpart in the system's primary language stays.
   */
  label?: string;
}) {
  return (
    <>
      <div className="route-progress" aria-hidden />
      <div className="shell py-10" role="status" aria-busy="true" aria-label={label}>
        <SkHeading wide={wide} />
        <div className="mt-8 space-y-4">{children ?? <SkRows />}</div>
      </div>
    </>
  );
}
