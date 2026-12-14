import { AppShell } from "@/components/app-shell";

/*
  Market, prices, status, FAQ and the other pages also open in the SAME frame
  as the panel (side menu, top bar). They used to live in a separate site
  layout with its own top menu.
*/
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
