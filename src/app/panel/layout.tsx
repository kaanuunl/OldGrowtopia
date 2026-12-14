import { AppShell } from "@/components/app-shell";
import { TermsGate } from "@/components/terms-gate";

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      {children}
      <TermsGate />
    </AppShell>
  );
}
