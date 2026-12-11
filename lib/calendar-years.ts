/**
 * 可选年份：月度指标、按日实绩、门店成本里出现过的年，再并上上海时区的当前年。
 * 新的一年不必先有 monthly_metrics 才会出现。
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface CompareYearSources {
  metricMonths?: readonly string[];
  /** YYYY-MM，或已经抽出的四位年份。 */
  dailyMonths?: readonly string[];
  costMonths?: readonly string[];
  /** 上海时区的当前年。传入后一定并进可选年份。 */
  calendarYear?: string | null;
}

function addYears(values: readonly string[] | undefined, into: Set<string>) {
  for (const value of values ?? []) {
    if (MONTH_RE.test(value)) into.add(value.slice(0, 4));
    else if (/^\d{4}$/.test(value)) into.add(value);
  }
}

/**
 * 数组参数只从这些月份取年。
 * 对象参数取月度、按日、成本的并集，并加上 calendarYear。
 */
export function compareYears(input: readonly string[] | CompareYearSources, calendarYear?: string | null): string[] {
  const years = new Set<string>();
  if (Array.isArray(input)) {
    addYears(input, years);
    if (calendarYear && /^\d{4}$/.test(calendarYear)) years.add(calendarYear);
    return [...years].sort();
  }
  const sources = input as CompareYearSources;
  addYears(sources.metricMonths, years);
  addYears(sources.dailyMonths, years);
  addYears(sources.costMonths, years);
  const year = sources.calendarYear ?? calendarYear ?? null;
  if (year && /^\d{4}$/.test(year)) years.add(year);
  return [...years].sort();
}

export function monthsOfYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
}
