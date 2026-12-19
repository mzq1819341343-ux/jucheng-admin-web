import { redirect } from "next/navigation";
import { canSeeSensitive, getCurrentUser } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function NetBreakdownPage() {
  const user = await getCurrentUser();
  if (!canSeeSensitive(user.role)) {
    redirect("/?denied=breakdown");
  }
  redirect("/business/aihuishou/reports?view=breakdown");
}
