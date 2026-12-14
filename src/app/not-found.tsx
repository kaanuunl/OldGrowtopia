import Link from "next/link";
import { getT } from "@/i18n";

export default async function NotFound() {
  const t = await getT();
  return (
    <div className="gt-sky relative flex min-h-dvh flex-col items-center justify-center px-4 pb-28 text-center">
      <p className="display text-gold-300" aria-hidden>404</p>
      <h1 className="gt-title mt-3 text-2xl">{t.errors.notFound}</h1>
      <p className="mt-3 max-w-md text-sm text-ink-200">
{t.errors.notFoundBody}
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link href="/" className="gt-btn">
          {t.errors.goHome}
        </Link>
        <Link href="/items" className="gt-btn gt-btn-blue">
          {t.items.title}
        </Link>
      </div>
      <div className="gt-ground absolute inset-x-0 bottom-0" aria-hidden />
    </div>
  );
}
