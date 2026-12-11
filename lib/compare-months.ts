/**
 * 两店对比的年份 / 月份与销售口径。
 *
 * 已有 monthly_metrics 的月份原样走 buildStoreComparison（到店分润、门店成本、
 * 净利暂定）。没有月度分润的月份不估算净利：销售只取经营概览同一套
 * presentDailySales 的门店回收（recycle_store_amount，按店名过滤，不含网单）。
 * 按日合计为 0 或没有这家店的行时，销售是「暂无」，不把 0 当成业绩。
 */

import { groupMoney, presentDailySales, type DetailRow } from "./daily-person-store-sales";
import { money, money2 } from "./format";
import {
  buildStoreComparison,
  type OperatingMetricInput,
  type StoreCostScopedInput,
} from "./operating";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ZERO = BigInt(0);
const HUNDRED = BigInt(100);

export type DailyMonthRead =
  | { status: "skipped" }
  | { status: "unavailable" }
  | { status: "ok"; detail: DetailRow[] };

export type CompareSales =
  | { kind: "metric"; amount: number | null }
  | { kind: "daily"; amount: string }
  | { kind: "empty" }
  | { kind: "unavailable" };

export interface CompareCell {
  month: string;
  sales: CompareSales;
  storeCosts: number | null;
  netAfterCosts: number | null;
  profitMargin: number | null;
}

export function compareYears(metricMonths: string[]): string[] {
  const years = new Set<string>();
  for (const month of metricMonths) {
    if (!MONTH_RE.test(month)) continue;
    years.add(month.slice(0, 4));
  }
  return [...years].sort();
}

export function monthsOfYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
}

/** 该年 12 个月里，还没有任何店月度行的月份。这些月才读按日门店回收。 */
export function monthsNeedingDailyRead(metricMonths: string[]): string[] {
  const have = new Set(metricMonths.filter((month) => MONTH_RE.test(month)));
  return compareYears(metricMonths).flatMap((year) => monthsOfYear(year).filter((month) => !have.has(month)));
}

export function dailyMonthHasSales(read: DailyMonthRead | undefined, storeNames: string[]): boolean {
  if (!read || read.status !== "ok") return false;
  return storeNames.some((name) => {
    const cents = recycleCents(read.detail, name);
    return cents != null && cents !== ZERO;
  });
}

export function selectCompareMonth(input: {
  metricMonths: string[];
  dailySalesMonths: string[];
  monthParam?: string | null;
  yearParam?: string | null;
}): { year: string; month: string } | null {
  const years = compareYears(input.metricMonths);
  if (years.length === 0) return null;
  const yearSet = new Set(years);
  const sales = [...input.metricMonths, ...input.dailySalesMonths].filter(
    (month) => MONTH_RE.test(month) && yearSet.has(month.slice(0, 4)),
  );
  sales.sort();

  const latestIn = (year: string) => {
    const inYear = sales.filter((month) => month.startsWith(`${year}-`));
    return inYear.length > 0 ? inYear[inYear.length - 1] : `${year}-01`;
  };

  const monthParam = input.monthParam ?? null;
  if (monthParam && MONTH_RE.test(monthParam) && yearSet.has(monthParam.slice(0, 4))) {
    return { year: monthParam.slice(0, 4), month: monthParam };
  }
  const yearParam = input.yearParam ?? null;
  if (yearParam && yearSet.has(yearParam)) {
    return { year: yearParam, month: latestIn(yearParam) };
  }
  const latest = sales[sales.length - 1];
  if (latest) return { year: latest.slice(0, 4), month: latest };
  const year = years[years.length - 1];
  return { year, month: latestIn(year) };
}

export function assembleStoreYear(input: {
  scope: string;
  storeName: string;
  metrics: OperatingMetricInput[];
  storeCosts: StoreCostScopedInput[];
  year: string;
  /** 键是 YYYY-MM。有月度分润的月份忽略这里的按日行。 */
  daily: Record<string, DailyMonthRead | undefined>;
}): CompareCell[] {
  const metricMonths = new Set(
    input.metrics.map((metric) => metric.month).filter((month) => MONTH_RE.test(month)),
  );
  const byMonth = new Map(
    buildStoreComparison({
      metrics: input.metrics,
      storeCosts: input.storeCosts,
      scope: input.scope,
    }).map((row) => [row.month, row]),
  );
  return monthsOfYear(input.year).map((month) => {
    if (metricMonths.has(month)) {
      const row = byMonth.get(month);
      if (!row) {
        return { month, sales: { kind: "metric", amount: null }, storeCosts: null, netAfterCosts: null, profitMargin: null };
      }
      return {
        month,
        sales: { kind: "metric", amount: row.profit },
        storeCosts: row.storeCosts,
        netAfterCosts: row.netAfterCosts,
        profitMargin: row.profitMargin,
      };
    }
    return {
      month,
      sales: dailySales(input.daily[month], input.storeName),
      storeCosts: sumScopeCosts(input.storeCosts, month, input.scope),
      netAfterCosts: null,
      profitMargin: null,
    };
  });
}

export function compareUnavailableText(user: { demo: boolean; role: string }): string {
  if (user.demo) return "没有按日实绩";
  if (user.role !== "owner") return "仅老板可看";
  return "暂时读不到";
}

export function compareSalesLabel(sales: CompareSales): "当月分润" | "门店回收" {
  return sales.kind === "metric" ? "当月分润" : "门店回收";
}

export function formatCompareSales(
  sales: CompareSales,
  place: "card" | "table",
  unavailableText: string,
): { text: string; numeric: boolean } {
  if (sales.kind === "empty") return { text: "暂无", numeric: false };
  if (sales.kind === "unavailable") return { text: unavailableText, numeric: false };
  if (sales.kind === "daily") return { text: groupMoney(sales.amount), numeric: true };
  if (sales.amount == null) return { text: "—", numeric: false };
  return {
    text: place === "card" ? money(sales.amount) : money2(sales.amount),
    numeric: true,
  };
}

/** 只加已经出数的月份。暂无 / 读不到不加 0。 */
export function sumCompareSales(rows: CompareSales[]): number | null {
  let sum = 0;
  let any = false;
  for (const row of rows) {
    if (row.kind === "metric" && row.amount != null) {
      any = true;
      sum += row.amount;
    } else if (row.kind === "daily") {
      any = true;
      sum += Number(row.amount);
    }
  }
  if (!any) return null;
  return Math.round(sum * 100) / 100;
}

export function sumCompareCosts(cells: CompareCell[]): number {
  return cells.reduce((sum, cell) => sum + (cell.storeCosts ?? 0), 0);
}

function dailySales(read: DailyMonthRead | undefined, storeName: string): CompareSales {
  if (!read || read.status !== "ok") return { kind: "unavailable" };
  const cents = recycleCents(read.detail, storeName);
  if (cents == null) return { kind: "unavailable" };
  if (cents === ZERO) return { kind: "empty" };
  const total = presentDailySales(read.detail, storeName).recycleStoreTotal;
  return { kind: "daily", amount: total };
}

function recycleCents(detail: DetailRow[], storeName: string): bigint | null {
  const view = presentDailySales(detail, storeName);
  if (view.daily.length === 0) return ZERO;
  return parseCents(view.recycleStoreTotal);
}

function parseCents(text: string): bigint | null {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(text);
  if (!match) return null;
  const cents = BigInt(match[2]) * HUNDRED + BigInt(match[3]);
  return match[1] === "-" ? -cents : cents;
}

function sumScopeCosts(costs: StoreCostScopedInput[], month: string, scope: string): number {
  return costs
    .filter((cost) => cost.month === month && cost.scope === scope)
    .reduce((sum, cost) => sum + Number(cost.amount ?? 0), 0);
}
