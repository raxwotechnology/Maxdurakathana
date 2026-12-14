import { redirect } from "next/navigation";

// The customer account area is /profile (real data); /orders and /loyalty sit alongside it.
export default function CustomerDashboardPage() {
  redirect("/profile");
}
