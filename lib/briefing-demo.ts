/**
 * 库没连上时用的样例事实。超时按运行当时的时间算，月份用当天，不写死成功。
 */

import { shanghaiClock } from "./briefing";
import { FALLBACK_COMBINED, FALLBACK_STORES } from "./data-core";
import { demoRealtimeSalary } from "./salary-realtime";
import { STORE_LABEL, type StoreScope } from "./stores";
import type { BriefingFacts, MonthFigure, ShipOrder } from "./briefing-facts";

export function catalogStores(): { id: string; name: string }[] {
  return (Object.keys(STORE_LABEL) as StoreScope[]).map((id) => ({ id, name: STORE_LABEL[id] }));
}

export function demoOrders(now: Date, stores: readonly { name: string }[]): ShipOrder[] {
  const t = now.getTime();
  const orders: ShipOrder[] = [];
  for (const store of stores) {
    orders.push({ storeName: store.name, placedAt: new Date(t - 20 * 3_600_000).toISOString(), shippedAt: null });
    orders.push({ storeName: store.name, placedAt: new Date(t - 2 * 3_600_000).toISOString(), shippedAt: null });
    orders.push({
      storeName: store.name,
      placedAt: new Date(t - 40 * 3_600_000).toISOString(),
      shippedAt: new Date(t - 30 * 3_600_000).toISOString(),
    });
  }
  return orders;
}

export function demoFacts(now: Date): BriefingFacts {
  const clock = shanghaiClock(now);
  const month = clock.date.slice(0, 7);
  const stores = catalogStores();
  const months: MonthFigure[] = [];
  for (const row of FALLBACK_COMBINED) {
    if (row.orders == null || row.profit == null) continue;
    months.push({ month: row.month, storeName: null, orders: row.orders, profit: row.profit });
  }
  for (const row of FALLBACK_STORES) {
    const name = STORE_LABEL[row.scope as StoreScope];
    if (!name || row.orders == null || row.profit == null) continue;
    months.push({ month: row.month, storeName: name, orders: row.orders, profit: row.profit });
  }
  const salary = demoRealtimeSalary(month);
  return {
    date: clock.date,
    month,
    stores,
    daily: [],
    months,
    orders: demoOrders(now, stores),
    qc: salary.people
      .filter((person) => person.mistake_total > 0)
      .map((person) => ({ personName: person.display_name, amount: person.mistake_total })),
    ordersSource: "样例发货记录",
    qcSource: "样例失误扣款",
    metricsSource: "月度汇总",
    sample: true,
    dailyReason: null,
  };
}
