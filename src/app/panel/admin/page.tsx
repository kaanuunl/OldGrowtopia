import { redirect } from "next/navigation";

/** The management panel moved to the overview (only staff see it). */
export default function AdminPage() {
  redirect("/panel");
}
