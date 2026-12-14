/**
 * 经营通报用的事实。超时和失误都按传入的记录计算，不预写「没有问题」。
 * 门店、月份、日期都来自调用方，不在句子里写死。
 */

import { money2, int } from "./format";

export interface ShipOrder {
  storeName: string;
  placedAt: string;
  shippedAt: string | null;
}

export interface QcFinding {
  personName: string;
  amount: number;
}

export interface MonthFigure {
  month: string;
  storeName: string | null;
  orders: number;
  profit: number;
}

export interface DailyFigure {
  day: string;
  storeName: string;
  amount: number;
}

export interface BriefingFacts {
  date: string;
  month: string;
  stores: { id: string; name: string }[];
  daily: DailyFigure[] | null;
  months: MonthFigure[];
  orders: ShipOrder[] | null;
  qc: QcFinding[] | null;
  ordersSource: string;
  qcSource: string;
  metricsSource: string;
  /** 没有连上公司库时为真。正文必须标明样例，不能写成查过的经营数据。 */
  sample: boolean;
  /** daily 为 null 时说明为什么没读到，不能写成「当天没有记录」。 */
  dailyReason: string | null;
}

export interface ShipInspection {
  looked: boolean;
  waiting: number;
  overdue: { storeName: string; hours: number }[];
}

export interface QcInspection {
  looked: boolean;
  people: number;
  total: number;
  lines: { personName: string; amount: number }[];
}

function waitingHours(placedAt: string, now: Date): number | null {
  const placed = Date.parse(placedAt);
  if (!Number.isFinite(placed)) return null;
  return Math.floor((now.getTime() - placed) / 3_600_000);
}

export function inspectShip(orders: ShipOrder[] | null, now: Date, thresholdHours: number): ShipInspection {
  if (orders == null) return { looked: false, waiting: 0, overdue: [] };
  const open = orders.filter((order) => order.shippedAt == null);
  const overdue: { storeName: string; hours: number }[] = [];
  for (const order of open) {
    const hours = waitingHours(order.placedAt, now);
    if (hours == null || hours < thresholdHours) continue;
    overdue.push({ storeName: order.storeName, hours });
  }
  return { looked: true, waiting: open.length, overdue };
}

export function inspectQc(rows: QcFinding[] | null): QcInspection {
  if (rows == null) return { looked: false, people: 0, total: 0, lines: [] };
  const lines = rows.filter((row) => row.personName.trim() && row.amount > 0);
  const total = lines.reduce((sum, row) => sum + row.amount, 0);
  return { looked: true, people: lines.length, total, lines };
}

export function shipSummary(inspection: ShipInspection, thresholdHours: number, source: string): { hasProblem: boolean; note: string } {
  if (!inspection.looked) {
    return { hasProblem: false, note: source };
  }
  const counts = new Map<string, number>();
  for (const row of inspection.overdue) counts.set(row.storeName, (counts.get(row.storeName) ?? 0) + 1);
  const where = [...counts.entries()].map(([name, count]) => `${name} ${count} 笔`).join("、");
  const head = `${source}：未发货 ${inspection.waiting} 笔，超过 ${thresholdHours} 小时 ${inspection.overdue.length} 笔`;
  if (inspection.overdue.length === 0) {
    return { hasProblem: false, note: `${head}。没有要提醒的，所以没有发送。` };
  }
  return { hasProblem: true, note: `${head}${where ? `（${where}）` : ""}。有要提醒的。` };
}

export function qcSummary(inspection: QcInspection, month: string, source: string): { hasProblem: boolean; note: string } {
  if (!inspection.looked) {
    return { hasProblem: false, note: source };
  }
  if (inspection.total <= 0) {
    return { hasProblem: false, note: `${source}：${month} 失误合计 0.00 元。没有要提醒的，所以没有发送。` };
  }
  const who = inspection.lines.map((line) => `${line.personName} ${money2(line.amount)} 元`).join("、");
  return {
    hasProblem: true,
    note: `${source}：${month} 有 ${inspection.people} 人，合计 ${money2(inspection.total)} 元（${who}）。有要提醒的。`,
  };
}

function latestCompany(months: readonly MonthFigure[]): MonthFigure | null {
  const rows = months.filter((row) => row.storeName == null).sort((a, b) => a.month.localeCompare(b.month));
  return rows[rows.length - 1] ?? null;
}

export function composeDaily(facts: BriefingFacts): string {
  const lines = [`【${facts.date} 当天经营】`];
  if (facts.sample) lines.push("这是样例，没有连上公司库，不是查到的经营数据。");
  if (facts.stores.length === 0 && !facts.sample) lines.push("没有门店名单，没有按店整理。");
  if (facts.daily == null) {
    lines.push(facts.dailyReason ?? "按日回收没有读到，没有写成当天没有记录。");
  } else {
    const today = facts.daily.filter((row) => row.day === facts.date);
    if (today.length === 0) {
      lines.push(`已读按日回收，${facts.date} 没有记录。`);
    } else {
      const names = facts.stores.length > 0
        ? facts.stores.map((store) => store.name)
        : [...new Set(today.map((row) => row.storeName))];
      for (const name of names) {
        const rows = today.filter((row) => row.storeName === name);
        if (rows.length === 0) {
          lines.push(`${name}：${facts.date} 没有按日回收记录。`);
          continue;
        }
        const amount = rows.reduce((sum, row) => sum + row.amount, 0);
        lines.push(`${name}：回收 ${money2(amount)} 元`);
      }
    }
  }
  const company = facts.months.filter((row) => row.storeName == null && row.month === facts.month);
  if (company.length === 0) {
    lines.push(`${facts.month} 还没有月度汇总。`);
    const latest = latestCompany(facts.months);
    if (latest) lines.push(`最近有数的是 ${latest.month}，单量 ${int(latest.orders)}，分润 ${money2(latest.profit)} 元。`);
  } else {
    const orders = company.reduce((sum, row) => sum + row.orders, 0);
    const profit = company.reduce((sum, row) => sum + row.profit, 0);
    lines.push(`${facts.month} 月度汇总：单量 ${int(orders)}，分润 ${money2(profit)} 元。`);
  }
  lines.push(`数字来自${facts.metricsSource}。`);
  return lines.join("\n");
}

export function composeMonth(facts: BriefingFacts): string {
  const lines = [`【${facts.month} 当月累计】`];
  if (facts.sample) lines.push("这是样例，没有连上公司库，不是查到的经营数据。");
  const company = facts.months.filter((row) => row.storeName == null && row.month === facts.month);
  if (company.length === 0) {
    lines.push(`${facts.month} 还没有月度汇总，没有拿别的月份顶上。`);
    const latest = latestCompany(facts.months);
    if (latest) lines.push(`最近有数的是 ${latest.month}，单量 ${int(latest.orders)}，分润 ${money2(latest.profit)} 元。`);
  } else {
    const orders = company.reduce((sum, row) => sum + row.orders, 0);
    const profit = company.reduce((sum, row) => sum + row.profit, 0);
    lines.push(`单量 ${int(orders)}，分润 ${money2(profit)} 元。`);
    for (const store of facts.stores) {
      const row = facts.months.find((item) => item.month === facts.month && item.storeName === store.name);
      lines.push(row
        ? `${store.name}：单量 ${int(row.orders)}，分润 ${money2(row.profit)} 元`
        : `${store.name}：${facts.month} 没有单店汇总。`);
    }
  }
  lines.push(`数字来自${facts.metricsSource}。`);
  return lines.join("\n");
}
