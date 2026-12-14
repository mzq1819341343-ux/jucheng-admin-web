/**
 * 到点执行。预览只空跑：不连接飞书，不发消息，不写数据库。
 */

import { DEFAULT_ALERTS, DEFAULT_SLOTS, shanghaiClock, type AlertRule, type BriefingSlot } from "./briefing";

export const DRY_RUN_NOTE = "预览空跑，未发飞书";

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
}

export interface RunReceipt {
  id: string;
  itemId: string;
  item: string;
  date: string;
  planned: string;
  actual: string;
  ok: boolean;
  reason: string;
  note: string;
  durationMs: number;
  nextAt: string;
  mode: "auto" | "retry";
}

export function releaseToFeishu(): { sent: false } {
  return { sent: false };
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

function autoId(date: string, itemId: string, planned: string): string {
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
    });
  }
  return jobs;
}

function noteFor(kind: RunJob["kind"]): string {
  if (kind === "ship") return "没有超时未发货，未发飞书";
  if (kind === "qc") return "没有质检失误，未发飞书";
  return DRY_RUN_NOTE;
}

export function executeDryRun(input: {
  job: RunJob;
  actual: string;
  elapsedMs: number;
  mode?: "auto" | "retry";
  retryIndex?: number;
}): RunReceipt {
  const sent = releaseToFeishu().sent;
  const mode = input.mode ?? "auto";
  const retryIndex = input.retryIndex ?? 1;
  const id = mode === "retry"
    ? `${input.job.date}|${input.job.itemId}|${input.job.planned}|retry|${retryIndex}`
    : autoId(input.job.date, input.job.itemId, input.job.planned);
  const nextAt = input.job.kind === "briefing" || input.job.everyMinutes == null
    ? `${addDays(input.job.date, 1)} ${input.job.planned}`
    : nextInterval(input.job.planned, input.job.date, input.job.everyMinutes);
  return {
    id,
    itemId: input.job.itemId,
    item: input.job.item,
    date: input.job.date,
    planned: input.job.planned,
    actual: input.actual,
    ok: sent === false,
    reason: sent === false ? "" : "预览不允许发到飞书",
    note: noteFor(input.job.kind),
    durationMs: Number.isFinite(input.elapsedMs) && input.elapsedMs > 0 ? Math.round(input.elapsedMs) : 0,
    nextAt,
    mode,
  };
}

export function isRunReceipt(value: unknown): value is RunReceipt {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<RunReceipt>;
  const sent = (value as { sent?: unknown }).sent;
  if (sent === true) return false;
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
    && row.note.includes("未发飞书")
    && typeof row.durationMs === "number"
    && row.durationMs >= 0
    && NEXT_RE.test(row.nextAt ?? "")
    && (row.mode === "auto" || row.mode === "retry")
    && (row.ok || row.reason.trim() !== "");
}

export function parseRunRequest(body: unknown, now: Date = new Date()): { ok: true; receipt: RunReceipt } | { ok: false; reason: string } {
  if (!body || typeof body !== "object") return { ok: false, reason: "没有要跑的项目" };
  const row = body as { itemId?: unknown; date?: unknown; planned?: unknown; mode?: unknown; everyMinutes?: unknown; retryIndex?: unknown };
  const itemId = typeof row.itemId === "string" ? row.itemId : "";
  const known = ITEMS[itemId];
  if (!known) return { ok: false, reason: "没有这一项" };
  if (typeof row.date !== "string" || !DATE_RE.test(row.date)) return { ok: false, reason: "日期不对" };
  if (typeof row.planned !== "string" || !TIME_RE.test(row.planned)) return { ok: false, reason: "时间不对" };
  const mode = row.mode === "retry" ? "retry" : "auto";
  const every = typeof row.everyMinutes === "number" && Number.isFinite(row.everyMinutes)
    ? Math.min(120, Math.max(5, Math.round(row.everyMinutes)))
    : known.kind === "briefing"
      ? null
      : 15;
  const retryIndex = typeof row.retryIndex === "number" && row.retryIndex > 0 ? Math.round(row.retryIndex) : 1;
  const clock = shanghaiClock(now);
  const started = Date.now();
  const receipt = executeDryRun({
    job: {
      itemId,
      item: known.item,
      date: row.date,
      planned: row.planned,
      kind: known.kind,
      everyMinutes: every,
    },
    actual: clock.minute,
    elapsedMs: Math.max(0, Date.now() - started),
    mode,
    retryIndex,
  });
  if (receipt.note.includes("未发飞书") === false || releaseToFeishu().sent !== false) {
    return { ok: false, reason: "预览不允许发到飞书" };
  }
  return { ok: true, receipt };
}

export function defaultItemIds(): string[] {
  return [...DEFAULT_SLOTS.map((slot) => slot.id), ...DEFAULT_ALERTS.map((alert) => alert.id)];
}
