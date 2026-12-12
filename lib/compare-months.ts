/**
 * 多店对比的年份 / 月份与销售口径。
 *
 * 已有 monthly_metrics 的月份原样走 buildStoreComparison（到店分润、门店成本、
 * 净利暂定）。没有月度分润的月份不估算净利：销售只取经营概览同一套
 * presentDailySales 的门店回收（recycle_store_amount，按店名过滤，不含网单）。
 * 按日合计为 0 或没有这家店的行时，销售是「暂无」，不把 0 当成业绩。
 *
 * 可选年份是月度指标、按日实绩、门店成本里出现过的年，再并上上海时区的当前年。
 * 新的一年不必先有 monthly_metrics 才会出现。
 */

import { compareYears, monthsOfYear, type CompareYearSources } from "./calendar-years";
import { groupMoney, presentDailySales, type DetailRow } from "./daily-person-store-sales";
import { money, money2 } from "./format";

export { compareYears, monthsOfYear };
export type { CompareYearSources };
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

/**
 * 这些年里还没有任何店月度行的月份。这些月才读按日门店回收。
 * 不传 years 时，年只从月度指标来（既有口径）。
 */
/**
 * 还要读按日回收的月份。
 * storeMonths 给出时，只要有一家店这个月没有月度分润，就读按日（新店不会被别的店挡住）。
 * throughMonth 之后的月份不读，避免预填的未来年打出一串空查询。
 */
export function monthsNeedingDailyRead(
  metricMonths: string[],
  years?: readonly string[],
  options?: { storeMonths?: readonly (readonly string[])[]; throughMonth?: string | null },
): string[] {
  const have = new Set(metricMonths.filter((month) => MONTH_RE.test(month)));
  const list = years ?? compareYears(metricMonths);
  const storeMonths = options?.storeMonths?.filter((months) => months.length >= 0) ?? null;
  const through = options?.throughMonth && MONTH_RE.test(options.throughMonth) ? options.throughMonth : null;
  return list.flatMap((year) => {
    if (!/^\d{4}$/.test(year)) return [];
    return monthsOfYear(year).filter((month) => {
      if (through && month > through) return false;
      if (storeMonths && storeMonths.length > 0) {
        return storeMonths.some((months) => !months.includes(month));
      }
      return !have.has(month);
    });
  });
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
  costMonths?: string[];
  calendarYear?: string | null;
  monthParam?: string | null;
  yearParam?: string | null;
}): { year: string; month: string } | null {
  const years = compareYears({
    metricMonths: input.metricMonths,
    dailyMonths: input.dailySalesMonths,
    costMonths: input.costMonths,
    calendarYear: input.calendarYear,
  });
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

/** 连续月份收成 2026-01~09；断开的段用顿号分开。没有合法月份时是「暂无」。 */
export function formatMonthSpan(months: readonly string[]): string {
  const valid = [...new Set(months.filter((month) => MONTH_RE.test(month)))].sort();
  if (valid.length === 0) return "暂无";
  const groups: string[][] = [];
  for (const month of valid) {
    const last = groups[groups.length - 1];
    if (!last) {
      groups.push([month]);
      continue;
    }
    const prev = last[last.length - 1];
    const consecutive = month.slice(0, 4) === prev.slice(0, 4) && Number(month.slice(5)) === Number(prev.slice(5)) + 1;
    if (consecutive) last.push(month);
    else groups.push([month]);
  }
  return groups
    .map((group) => {
      if (group.length === 1) return group[0];
      const start = group[0];
      const end = group[group.length - 1];
      return start.slice(0, 4) === end.slice(0, 4) ? `${start}~${end.slice(5)}` : `${start}~${end}`;
    })
    .join("、");
}

/** 同一年收成「11、12 月」；跨年时退回月份区间。 */
export function formatDailyMonthPhrase(months: readonly string[]): string {
  const valid = [...new Set(months.filter((month) => MONTH_RE.test(month)))].sort();
  if (valid.length === 0) return "";
  const year = valid[0].slice(0, 4);
  if (valid.every((month) => month.slice(0, 4) === year)) {
    return `${valid.map((month) => String(Number(month.slice(5)))).join("、")} 月`;
  }
  return formatMonthSpan(valid);
}

/** 完整净利口径的说明。只有一个月时写成「目前只有 YYYY-MM 完整」。 */
export function formatCompletePhrase(months: readonly string[]): string {
  const valid = [...new Set(months.filter((month) => MONTH_RE.test(month)))].sort();
  if (valid.length === 0) return "暂无完整口径月份";
  if (valid.length === 1) return `目前只有 ${valid[0]} 完整`;
  return `完整口径月份：${formatMonthSpan(valid)}`;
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

export interface CompareSalesTotals {
  /** 月度分润合计。没有分润月时为 null。 */
  profit: number | null;
  /** 按日门店回收合计。没有回收月时为 null。不与分润相加。 */
  recycle: number | null;
}

/** 分润和门店回收分开加。暂无 / 读不到不加 0，两种口径也不合成一个数。 */
export function sumCompareSales(rows: CompareSales[]): CompareSalesTotals {
  let profit = 0;
  let recycle = 0;
  let anyProfit = false;
  let anyRecycle = false;
  for (const row of rows) {
    if (row.kind === "metric" && row.amount != null) {
      anyProfit = true;
      profit += row.amount;
    } else if (row.kind === "daily") {
      anyRecycle = true;
      recycle += Number(row.amount);
    }
  }
  return {
    profit: anyProfit ? Math.round(profit * 100) / 100 : null,
    recycle: anyRecycle ? Math.round(recycle * 100) / 100 : null,
  };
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
