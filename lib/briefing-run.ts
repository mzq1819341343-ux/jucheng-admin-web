/**
 * 到点要跑的项目，以及一次真实检查后的回执。
 * 没发出去时回执写没有发送和原因，不写成已发送成功。
 */

import { DEFAULT_ALERTS, DEFAULT_SLOTS, type AlertRule, type BriefingSlot } from "./briefing";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NEXT_RE = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;

const ITEMS: Record<string, { item: string; kind: "briefing" | "ship" | "qc" }> = {
  first: { item: "第一次通报", kind: "briefing" },
  second: { item: "第二次通报", kind: "briefing" },
  third: { item: "第三次通报", kind: "briefing" },
  month: { item: "每日经营月报", kind: "briefing" },
  ship: { item: "超时还没发货", kind: "ship" },
  qc: { item: "质检有失误", kind: "qc" },
};

export interface RunJob {
  itemId: string;
  item: string;
  date: string;
  planned: string;
  kind: "briefing" | "ship" | "qc";
  everyMinutes: number | null;
  thresholdHours: number | null;
}

export interface RunReceipt {
  id: string;
  itemId: string;
  item: string;
  date: string;
  planned: string;
  actual: string;
  ok: boolean;
  delivered: boolean;
  looked: boolean;
  reason: string;
  note: string;
  body: string;
  durationMs: number;
  nextAt: string;
  mode: "auto" | "retry" | "manual";
}

export function minuteOf(value: string): number {
  const [hour, minute] = value.split(":").map((part) => Number(part));
  return hour * 60 + minute;
}

export function minuteText(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hour = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map((part) => Number(part));
  const next = new Date(Date.UTC(year, month - 1, day + days));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1) return "不到 1 毫秒";
  if (ms < 1000) return `${Math.round(ms)} 毫秒`;
  return `${(ms / 1000).toFixed(1)} 秒`;
}

export function describeItem(itemId: string): { item: string; kind: "briefing" | "ship" | "qc" } | null {
  return ITEMS[itemId] ?? null;
}

export function autoId(date: string, itemId: string, planned: string): string {
  return `${date}|${itemId}|${planned}|auto`;
}

export function nextDaily(time: string, date: string, minute: string): string {
  if (time > minute) return `${date} ${time}`;
  return `${addDays(date, 1)} ${time}`;
}

export function nextInterval(planned: string, date: string, everyMinutes: number): string {
  const step = Math.min(120, Math.max(5, everyMinutes));
  const next = minuteOf(planned) + step;
  if (next >= 1440) return `${addDays(date, 1)} ${minuteText(next)}`;
  return `${date} ${minuteText(next)}`;
}

export function soonestNext(slots: BriefingSlot[], alerts: AlertRule[], date: string, minute: string): string {
  const times: string[] = [];
  for (const slot of slots) {
    if (!slot.enabled) continue;
    times.push(nextDaily(slot.time, date, minute));
  }
  for (const alert of alerts) {
    if (!alert.enabled) continue;
    const now = minuteOf(minute);
    const step = Math.min(120, Math.max(5, alert.everyMinutes));
    const next = now + (now % step === 0 ? step : step - (now % step));
    times.push(next >= 1440 ? `${addDays(date, 1)} ${minuteText(next)}` : `${date} ${minuteText(next)}`);
  }
  times.sort();
  return times[0] ?? "—";
}

function latestBoundary(everyMinutes: number, minute: string): string {
  const step = Math.min(120, Math.max(5, everyMinutes));
  const now = minuteOf(minute);
  return minuteText(now - (now % step));
}

export function dueJobs(input: {
  slots: BriefingSlot[];
  alerts: AlertRule[];
  receipts: readonly { id: string }[];
  date: string;
  minute: string;
}): RunJob[] {
  const seen = new Set(input.receipts.map((receipt) => receipt.id));
  const jobs: RunJob[] = [];
  for (const slot of input.slots) {
    if (!slot.enabled || slot.time > input.minute) continue;
    const id = autoId(input.date, slot.id, slot.time);
    if (seen.has(id)) continue;
    const known = ITEMS[slot.id];
    if (!known) continue;
    jobs.push({
      itemId: slot.id,
      item: known.item,
      date: input.date,
      planned: slot.time,
      kind: "briefing",
      everyMinutes: null,
      thresholdHours: null,
    });
  }
  for (const alert of input.alerts) {
    if (!alert.enabled) continue;
    const planned = latestBoundary(alert.everyMinutes, input.minute);
    const id = autoId(input.date, alert.id, planned);
    if (seen.has(id)) continue;
    const known = ITEMS[alert.id];
    if (!known) continue;
    jobs.push({
      itemId: alert.id,
      item: known.item,
      date: input.date,
      planned,
      kind: known.kind,
      everyMinutes: alert.everyMinutes,
      thresholdHours: alert.thresholdHours,
    });
  }
  return jobs;
}

export function manualJobs(slots: BriefingSlot[], alerts: AlertRule[], date: string, minute: string): RunJob[] {
  const jobs: RunJob[] = [];
  for (const slot of slots) {
    if (!slot.enabled) continue;
    const known = ITEMS[slot.id];
    if (!known) continue;
    jobs.push({
      itemId: slot.id,
      item: known.item,
      date,
      planned: slot.time,
      kind: "briefing",
      everyMinutes: null,
      thresholdHours: null,
    });
  }
  for (const alert of alerts) {
    if (!alert.enabled) continue;
    const known = ITEMS[alert.id];
    if (!known) continue;
    jobs.push({
      itemId: alert.id,
      item: known.item,
      date,
      planned: minute,
      kind: known.kind,
      everyMinutes: alert.everyMinutes,
      thresholdHours: alert.thresholdHours,
    });
  }
  return jobs;
}

export function nextFor(job: RunJob): string {
  if (job.kind === "briefing" || job.everyMinutes == null) return `${addDays(job.date, 1)} ${job.planned}`;
  return nextInterval(job.planned, job.date, job.everyMinutes);
}

export function isRunReceipt(value: unknown): value is RunReceipt {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<RunReceipt>;
  if (row.delivered !== true && row.delivered !== false) return false;
  if (row.looked !== true && row.looked !== false) return false;
  if (typeof row.body !== "string") return false;
  if (row.reason?.includes("已发送成功") || row.note?.includes("已发送成功")) return false;
  if (row.delivered === true && !row.note?.includes("已发到")) return false;
  return typeof row.id === "string"
    && typeof row.itemId === "string"
    && ITEMS[row.itemId] != null
    && row.item === ITEMS[row.itemId].item
    && DATE_RE.test(row.date ?? "")
    && TIME_RE.test(row.planned ?? "")
    && TIME_RE.test(row.actual ?? "")
    && typeof row.ok === "boolean"
    && typeof row.reason === "string"
    && typeof row.note === "string"
    && typeof row.durationMs === "number"
    && row.durationMs >= 0
    && NEXT_RE.test(row.nextAt ?? "")
    && (row.mode === "auto" || row.mode === "retry" || row.mode === "manual")
    && (row.ok || row.reason.trim() !== "")
    && (row.delivered || row.reason.includes("没有发送") || row.note.includes("没有发送") || row.note.includes("读不到") || !row.looked);
}

export function defaultItemIds(): string[] {
  return [...DEFAULT_SLOTS.map((slot) => slot.id), ...DEFAULT_ALERTS.map((alert) => alert.id)];
}
