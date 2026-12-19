import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function StoreCostsPage() {
  const user = await getCurrentUser();
  if (user.role === "staff") redirect("/?denied=costs");
  redirect("/business/aihuishou/reports?view=costs");
}
