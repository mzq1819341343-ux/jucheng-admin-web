import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  query.set("view", "compare");
  if (params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month)) query.set("month", params.month);
  if (params.year && /^\d{4}$/.test(params.year)) query.set("year", params.year);
  redirect(`/business/aihuishou/reports?${query}`);
}
