import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { getT } from "@/i18n";
import { itemAdminLabels } from "@/i18n/item-admin";
import { ItemEditor } from "@/components/item-editor";

export const dynamic = "force-dynamic";

/* Add an item to OldPricer (staff). Saving opens the new item's page (lib/item-admin-actions). */
export default async function NewItemPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  if (!isStaff(user.role)) redirect("/items");
  const l = itemAdminLabels(t.locale);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <nav className="text-sm text-ink-400">
        <Link href="/items" className="hover:text-ink-100">OldPricer</Link> / {l.addTitle}
      </nav>
      <section className="gt-panel p-5">
        <h1 className="gt-title text-2xl">{l.addTitle}</h1>
        <p className="mb-4 mt-1 text-sm text-ink-400">{l.addNote}</p>
        <ItemEditor labels={l} categoryLabels={t.itemCategories} />
      </section>
    </div>
  );
}
