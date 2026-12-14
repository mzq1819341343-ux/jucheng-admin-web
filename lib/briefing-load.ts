/**
 * 到点执行用的事实。连上公司库就只读库，读不到就写明原因，不用样例顶上。
 * 没配库时才给样例，并且正文标明不是查到的经营数据。不写库。
 */

import { shanghaiClock } from "./briefing";
import type { BriefingFacts, DailyFigure, MonthFigure, QcFinding, ShipOrder } from "./briefing-facts";
import { FALLBACK_COMBINED } from "./data-core";
import { demoRealtimeSalary } from "./salary-realtime";
import { createServiceRoleClient } from "./supabase/service";

const NO_SHIP = "没有发货或订单记录，没法判断超时，所以没有发送。没有编订单笔数。";
const SAMPLE_DAILY = "样例没有按日回收。没有连上公司库，没有去读当天的按日回收，不能写成没有记录。";
const ORDER_TABLES = ["orders", "shipments", "unshipped_orders", "aihuishou_orders"] as const;

type Db = NonNullable<ReturnType<typeof createServiceRoleClient>>;

function companyReady(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function missingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /PGRST205|42P01|schema cache|does not exist|Could not find/i.test(text);
}

export function sampleFacts(now: Date): BriefingFacts {
  const clock = shanghaiClock(now);
  const month = clock.date.slice(0, 7);
  const months: MonthFigure[] = [];
  for (const row of FALLBACK_COMBINED) {
    if (row.orders == null || row.profit == null) continue;
    months.push({ month: row.month, storeName: null, orders: row.orders, profit: row.profit });
  }
  const salary = demoRealtimeSalary(month);
  return {
    date: clock.date,
    month,
    stores: [],
    daily: null,
    months,
    orders: null,
    qc: salary.people
      .filter((person) => person.mistake_total > 0)
      .map((person) => ({ personName: person.display_name, amount: person.mistake_total })),
    ordersSource: `样例。${NO_SHIP}`,
    qcSource: "样例失误扣款，不是公司库",
    metricsSource: "样例月度汇总，不是公司库",
    sample: true,
    dailyReason: SAMPLE_DAILY,
  };
}

function moneyOf(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : 0;
}

function textOf(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function ordersFromRows(rows: Record<string, unknown>[]): ShipOrder[] | null {
  const orders: ShipOrder[] = [];
  for (const row of rows) {
    const storeName = textOf(row, ["store_name", "store", "shop_name", "门店"]);
    const placedAt = textOf(row, ["placed_at", "created_at", "order_time", "ordered_at"]);
    if (!storeName || !placedAt) continue;
    const shippedAt = textOf(row, ["shipped_at", "ship_time", "delivered_at"]) || null;
    const status = textOf(row, ["status", "ship_status"]);
    const stillOpen = shippedAt == null || /未发货|待发货/.test(status);
    orders.push({ storeName, placedAt, shippedAt: stillOpen ? null : shippedAt });
  }
  return orders.length > 0 ? orders : null;
}

async function readOrders(db: Db): Promise<{ orders: ShipOrder[] | null; source: string }> {
  let sawTable = false;
  for (const table of ORDER_TABLES) {
    const res = await db.from(table).select("*").limit(200);
    if (res.error) {
      if (missingTable(res.error)) continue;
      return { orders: null, source: "发货记录读失败，没法判断超时，所以没有发送。没有改用样例订单。" };
    }
    sawTable = true;
    const rows = Array.isArray(res.data) ? res.data as Record<string, unknown>[] : [];
    const orders = ordersFromRows(rows);
    if (orders) return { orders, source: "公司库里的发货记录" };
  }
  if (sawTable) {
    return { orders: null, source: "公司库有订单表，但读不出下单和发货时间，没法判断超时，所以没有发送。" };
  }
  return { orders: null, source: `公司库里${NO_SHIP}` };
}

async function readCompany(now: Date, db: Db): Promise<BriefingFacts> {
  const clock = shanghaiClock(now);
  const month = clock.date.slice(0, 7);
  const storeRes = await db.from("stores").select("id, name").order("name", { ascending: true });
  const stores = storeRes.error || !Array.isArray(storeRes.data)
    ? []
    : storeRes.data.flatMap((item) => {
      const row = item as { id?: unknown; name?: unknown };
      if (typeof row.id !== "string" || typeof row.name !== "string") return [];
      const id = row.id.trim();
      const name = row.name.trim();
      if (!id || !name) return [];
      return [{ id, name }];
    });
  const names = new Map(stores.map((store) => [store.id, store.name]));

  const dailyRes = await db.from("daily_person_store_sales").select("day, store_name, recycle_store_amount, recycle_online_amount").eq("day", clock.date);
  let daily: DailyFigure[] | null = null;
  let dailyReason: string | null = null;
  if (dailyRes.error || !Array.isArray(dailyRes.data)) {
    dailyReason = "按日回收没有读到（表不存在或没有读取权限），没有写成当天没有记录，也没有改用样例。";
  } else {
    daily = [];
    for (const item of dailyRes.data) {
      const row = item as { day?: unknown; store_name?: unknown; recycle_store_amount?: unknown; recycle_online_amount?: unknown };
      if (typeof row.day !== "string" || typeof row.store_name !== "string") continue;
      daily.push({
        day: row.day,
        storeName: row.store_name.trim(),
        amount: moneyOf(row.recycle_store_amount) + moneyOf(row.recycle_online_amount),
      });
    }
  }

  const metricRes = await db.from("monthly_metrics").select("month, scope, orders, profit");
  const months: MonthFigure[] = [];
  let metricsSource = "公司库月度汇总";
  if (metricRes.error || !Array.isArray(metricRes.data)) {
    metricsSource = "月度汇总没有读到（表不存在或没有读取权限），没有改用样例。";
  } else {
    for (const item of metricRes.data) {
      const row = item as { month?: unknown; scope?: unknown; orders?: unknown; profit?: unknown };
      if (typeof row.month !== "string" || typeof row.scope !== "string") continue;
      const orders = moneyOf(row.orders);
      const profit = moneyOf(row.profit);
      if (row.scope === "combined") {
        months.push({ month: row.month, storeName: null, orders, profit });
        continue;
      }
      months.push({ month: row.month, storeName: names.get(row.scope) ?? row.scope, orders, profit });
    }
  }

  const qcRes = await db.from("salary_mistake_deduction").select("person_name, amount").eq("month", month);
  let qc: QcFinding[] | null = null;
  let qcSource = "公司库失误扣款";
  if (qcRes.error || !Array.isArray(qcRes.data)) {
    qcSource = "失误扣款没有读到（表不存在或没有读取权限），没有当成没有失误，也没有改用样例。所以没有发送。";
  } else {
    const cents = new Map<string, number>();
    for (const item of qcRes.data) {
      const row = item as { person_name?: unknown; amount?: unknown };
      if (typeof row.person_name !== "string" || !row.person_name.trim()) continue;
      const amount = moneyOf(row.amount);
      if (amount <= 0) continue;
      cents.set(row.person_name.trim(), (cents.get(row.person_name.trim()) ?? 0) + Math.round(amount * 100));
    }
    qc = [...cents.entries()].map(([personName, value]) => ({ personName, amount: value / 100 }));
  }

  const shipping = await readOrders(db);
  const storeGap = storeRes.error ? "门店名单没有读到，没有用固定店名代替。" : "";
  return {
    date: clock.date,
    month,
    stores,
    daily,
    months,
    orders: shipping.orders,
    qc,
    ordersSource: shipping.source,
    qcSource,
    metricsSource: storeGap ? `${metricsSource} ${storeGap}` : metricsSource,
    sample: false,
    dailyReason,
  };
}

export function briefingUsesCompanyData(): boolean {
  return companyReady() && createServiceRoleClient() != null;
}

export async function loadBriefingFacts(now: Date = new Date()): Promise<BriefingFacts> {
  if (!companyReady()) return sampleFacts(now);
  const db = createServiceRoleClient();
  if (!db) return sampleFacts(now);
  try {
    return await readCompany(now, db);
  } catch {
    const clock = shanghaiClock(now);
    return {
      ...sampleFacts(now),
      sample: false,
      date: clock.date,
      month: clock.date.slice(0, 7),
      months: [],
      qc: null,
      dailyReason: "公司库没有读成，没有改用样例，也不能写成当天没有记录。",
      ordersSource: "公司库没有读成，没有发货数据，没法判断超时，所以没有发送。",
      qcSource: "失误扣款没有读成，没有当成没有失误，所以没有发送。",
      metricsSource: "月度汇总没有读成，没有改用样例。",
    };
  }
}
