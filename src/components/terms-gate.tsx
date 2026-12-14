import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { acceptTermsAction } from "@/lib/actions";
import { acceptedCurrentTerms } from "@/lib/terms";
import { getT } from "@/i18n";
import { ActionForm } from "@/components/form";

/**
 * Members who signed up before the user agreement (or before its current
 * version) accept it here. The panel stays behind this dialog until they do;
 * new members accept it in the sign-up form.
 */
export async function TermsGate() {
  const user = await getCurrentUser();
  if (!user || acceptedCurrentTerms(user)) return null;
  const t = await getT();
  const [before, after] = t.terms.acceptLabel.split("{link}");
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="terms-gate-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4">
      <div className="gt-panel w-full max-w-md overflow-hidden">
        <div className="gt-dialog-head px-6 py-4 text-center">
          <h2 id="terms-gate-title" className="gt-title text-xl">{t.terms.gateTitle}</h2>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-sm text-ink-200">{t.terms.gateBody}</p>
          <ActionForm action={acceptTermsAction} submitLabel={t.terms.gateButton} submitClassName="gt-btn w-full">
            <label className="flex items-start gap-2.5 text-sm text-ink-200">
              <input type="checkbox" name="acceptTerms" value="1" required className="mt-0.5 h-4 w-4 shrink-0 accent-grass-500" />
              <span>
                {before}
                <Link href="/terms" target="_blank" className="gt-link">{t.terms.agreementTitle}</Link>
                {after}
              </span>
            </label>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
