/**
 * 两页共用的按日读取。没有月度分润的月份才读。不是老板不发 service role 查询。
 */

import { readDailySalesForOwner, type DetailRow } from "./daily-person-store-sales";
import type { DailyMonthRead } from "./compare-months";

export async function loadGapDaily(input: {
  role: string | null;
  months: string[];
}): Promise<Record<string, DailyMonthRead>> {
  const entries = await Promise.all(
    input.months.map(async (month) => {
      if (!input.role) return [month, { status: "skipped" } as const] as const;
      const result = await readDailySalesForOwner({ role: input.role, month });
      if (!result.ok) return [month, { status: "unavailable" } as const] as const;
      return [month, { status: "ok", detail: result.detail } as const] as const;
    }),
  );
  return Object.fromEntries(entries);
}

export function dailyNamesFromReads(daily: Record<string, DailyMonthRead | undefined>): string[] {
  const names: string[] = [];
  for (const read of Object.values(daily)) {
    if (!read || read.status !== "ok") continue;
    for (const row of read.detail as DetailRow[]) names.push(row.store_name);
  }
  return names;
}
