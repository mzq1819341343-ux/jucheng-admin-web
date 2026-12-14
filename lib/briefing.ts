/**
 * 经营通报的预览规则。发送和飞书连接保持关闭，不读密钥，不写数据库。
 */

import { isExcludedStore, knownStoreName } from "./store-catalog";

export const FEISHU_SEND_ENABLED = false;
export const PREVIEW_HOLD_REASON = "预览阶段不往飞书发消息";

export interface BriefingSlot {
  id: string;
  label: string;
  kind: "intraday" | "month";
  time: string;
  enabled: boolean;
}

export interface AlertRule {
  id: "ship" | "qc";
  label: string;
  everyMinutes: number;
  thresholdHours: number | null;
  enabled: boolean;
}

export interface SendRecord {
  id: string;
  slotId: string;
  label: string;
  date: string;
  planned: string;
  actual: string | null;
  ok: false;
  reason: string;
  kind: "due" | "retry";
}

export interface NamedStore {
  id: string;
  name: string;
}

export interface StoreSighting {
  id?: string | null;
  name?: string | null;
}

export interface StoreCheck {
  matched: NamedStore[];
  missing: NamedStore[];
  stray: string[];
}

export const OPS_ASSESSMENT = [
  { id: "closeRate", label: "成交率" },
  { id: "wecomReply", label: "企微回复" },
  { id: "deliveryAdd", label: "交付添加" },
  { id: "acquire", label: "拉新" },
  { id: "leaveStore", label: "离店" },
] as const;

export type OpsMetricId = (typeof OPS_ASSESSMENT)[number]["id"];

export const DEFAULT_SLOTS: BriefingSlot[] = [
  { id: "first", label: "第一次通报", kind: "intraday", time: "16:00", enabled: true },
  { id: "second", label: "第二次通报", kind: "intraday", time: "18:00", enabled: true },
  { id: "third", label: "第三次通报", kind: "intraday", time: "20:00", enabled: true },
  { id: "month", label: "每日经营月报", kind: "month", time: "11:30", enabled: false },
];

export const DEFAULT_ALERTS: AlertRule[] = [
  { id: "ship", label: "超时还没发货", everyMinutes: 15, thresholdHours: 12, enabled: true },
  { id: "qc", label: "质检有失误", everyMinutes: 15, thresholdHours: null, enabled: false },
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function shanghaiClock(now: Date = new Date()): { date: string; minute: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  let hour = pick("hour");
  if (hour === "24") hour = "00";
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    minute: `${hour.padStart(2, "0")}:${pick("minute").padStart(2, "0")}`,
  };
}

export function attemptSend(): { ok: false; reason: string } {
  return { ok: false, reason: PREVIEW_HOLD_REASON };
}

export function cleanGroupName(value: string): string {
  const text = value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
  if (/https?:|webhook|token|secret|key=/i.test(text)) return "";
  return text;
}

export function groupGlance(groupName: string): string {
  const name = cleanGroupName(groupName);
  if (!name) return "还没绑上";
  return `记下了「${name}」，还没连上飞书`;
}

function cloneSlots(slots: BriefingSlot[]): BriefingSlot[] {
  return slots.map((slot) => ({ ...slot }));
}

function cloneAlerts(alerts: AlertRule[]): AlertRule[] {
  return alerts.map((rule) => ({ ...rule }));
}

export function sanitizeSlots(value: unknown): BriefingSlot[] {
  if (!Array.isArray(value)) return cloneSlots(DEFAULT_SLOTS);
  const byId = new Map<string, BriefingSlot>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<BriefingSlot>;
    const base = DEFAULT_SLOTS.find((slot) => slot.id === row.id);
    if (!base || typeof row.time !== "string" || !TIME_RE.test(row.time)) continue;
    byId.set(base.id, {
      ...base,
      time: row.time,
      enabled: row.enabled === true,
    });
  }
  return DEFAULT_SLOTS.map((slot) => byId.get(slot.id) ?? { ...slot });
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function sanitizeAlerts(value: unknown): AlertRule[] {
  if (!Array.isArray(value)) return cloneAlerts(DEFAULT_ALERTS);
  const byId = new Map<string, AlertRule>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<AlertRule>;
    const base = DEFAULT_ALERTS.find((rule) => rule.id === row.id);
    if (!base) continue;
    byId.set(base.id, {
      ...base,
      everyMinutes: clampInt(row.everyMinutes, 5, 120, base.everyMinutes),
      thresholdHours: base.thresholdHours == null ? null : clampInt(row.thresholdHours, 1, 72, base.thresholdHours),
      enabled: row.enabled === true,
    });
  }
  return DEFAULT_ALERTS.map((rule) => byId.get(rule.id) ?? { ...rule });
}

export function isSendRecord(value: unknown): value is SendRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<SendRecord>;
  return typeof row.id === "string"
    && typeof row.slotId === "string"
    && typeof row.label === "string"
    && typeof row.date === "string"
    && TIME_RE.test(row.planned ?? "")
    && (row.actual == null || typeof row.actual === "string")
    && row.ok === false
    && row.reason === PREVIEW_HOLD_REASON
    && (row.kind === "due" || row.kind === "retry");
}

export function dueRecords(slots: BriefingSlot[], records: SendRecord[], date: string, minute: string): SendRecord[] {
  const held = attemptSend();
  const next: SendRecord[] = [];
  for (const slot of slots) {
    if (!slot.enabled || slot.time > minute) continue;
    const id = `${date}|${slot.id}|${slot.time}|due`;
    if (records.some((record) => record.id === id) || next.some((record) => record.id === id)) continue;
    next.push({
      id,
      slotId: slot.id,
      label: slot.label,
      date,
      planned: slot.time,
      actual: null,
      ok: held.ok,
      reason: held.reason,
      kind: "due",
    });
  }
  return next;
}

export function retryRecord(record: SendRecord, records: SendRecord[]): SendRecord {
  const held = attemptSend();
  const n = records.filter((item) => item.slotId === record.slotId && item.date === record.date && item.kind === "retry").length + 1;
  return {
    id: `${record.date}|${record.slotId}|${record.planned}|retry|${n}`,
    slotId: record.slotId,
    label: record.label,
    date: record.date,
    planned: record.planned,
    actual: null,
    ok: held.ok,
    reason: held.reason,
    kind: "retry",
  };
}

export interface BriefingGlance {
  group: string;
  today: string;
  failures: number;
}

export function briefingGlance(input: {
  groupName: string;
  slots: BriefingSlot[];
  alerts: AlertRule[];
  receipts: readonly { date: string; ok: boolean }[];
  pending: number;
  date: string;
  minute: string;
}): BriefingGlance {
  const todayReceipts = input.receipts.filter((receipt) => receipt.date === input.date);
  const failures = todayReceipts.filter((receipt) => !receipt.ok).length;
  const enabled = input.slots.some((slot) => slot.enabled) || input.alerts.some((alert) => alert.enabled);
  if (!enabled) {
    return { group: groupGlance(input.groupName), today: "今天没有要跑的", failures };
  }
  const dueSlot = input.slots.some((slot) => slot.enabled && slot.time <= input.minute);
  const dueAlert = input.alerts.some((alert) => alert.enabled);
  const ran = todayReceipts.some((receipt) => receipt.ok);
  let today = "还没到点";
  if (failures > 0) today = "有失败";
  else if (input.pending > 0 && ran) today = "有到点的还没跑完";
  else if (input.pending > 0) today = "到点了，还没跑";
  else if (ran) today = "今天已跑";
  else if (!dueSlot && !dueAlert) today = "还没到点";
  return { group: groupGlance(input.groupName), today, failures };
}

export function alertStatus(rule: AlertRule): string {
  if (!rule.enabled) return "已关闭";
  if (rule.id === "ship" && rule.thresholdHours != null) {
    return `每 ${rule.everyMinutes} 分钟看一次，超过 ${rule.thresholdHours} 小时算超时。没有发货记录，所以不会提醒。`;
  }
  return `每 ${rule.everyMinutes} 分钟看一次。没有质检记录，所以不会提醒。`;
}

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, "");
}

function keysOf(id: string | null | undefined, name: string | null | undefined): string[] {
  const keys = new Set<string>();
  const idText = norm(id);
  const nameText = norm(name);
  if (idText) keys.add(idText);
  if (nameText) keys.add(nameText);
  if (idText) {
    const known = knownStoreName(idText);
    if (known) keys.add(norm(known));
  }
  return [...keys].filter((key) => !isExcludedStore(key));
}

export function reconcileStores(registered: NamedStore[], sightings: StoreSighting[]): StoreCheck {
  const roster = registered
    .map((store) => ({ id: store.id.trim(), name: store.name.trim() }))
    .filter((store) => store.id && !isExcludedStore(store.id) && !isExcludedStore(store.name));
  const used = new Set<string>();
  const stray: string[] = [];
  const seenStray = new Set<string>();

  for (const sighting of sightings) {
    const keys = keysOf(sighting.id, sighting.name);
    if (keys.length === 0) continue;
    const hit = roster.find((store) => {
      const own = keysOf(store.id, store.name);
      return own.some((key) => keys.includes(key));
    });
    if (hit) {
      used.add(hit.id);
      continue;
    }
    const label = norm(sighting.name) || norm(sighting.id);
    if (!label || seenStray.has(label)) continue;
    seenStray.add(label);
    stray.push(sighting.name?.trim() || sighting.id?.trim() || label);
  }

  return {
    matched: roster.filter((store) => used.has(store.id)),
    missing: roster.filter((store) => !used.has(store.id)),
    stray,
  };
}

export function assessmentMonth(selectedYear: string, calendarMonth: string, metricMonths: readonly string[]): string {
  if (calendarMonth.startsWith(`${selectedYear}-`)) return calendarMonth;
  const inYear = metricMonths.filter((month) => month.startsWith(`${selectedYear}-`)).sort();
  return inYear[inYear.length - 1] ?? `${selectedYear}-01`;
}

export interface OpsRow {
  name: string;
  store: string;
  values: Record<OpsMetricId, null>;
}

export function opsAssessment(people: readonly { name: string; store: string }[]): {
  rows: OpsRow[];
  missing: string[];
  weak: [];
} {
  const missing = OPS_ASSESSMENT.map((item) => item.label);
  const rows = people
    .map((person) => ({ name: person.name.trim(), store: person.store.trim() }))
    .filter((person) => person.name)
    .map((person) => ({
      name: person.name,
      store: person.store || "—",
      values: {
        closeRate: null,
        wecomReply: null,
        deliveryAdd: null,
        acquire: null,
        leaveStore: null,
      },
    }));
  return { rows, missing, weak: [] };
}

export interface PosterLine {
  label: string;
  value: string;
}

export function posterLines(input: {
  month: string;
  orders: string;
  profit: string;
  door: string;
  stores: { name: string; profit: string }[];
}): PosterLine[] {
  const lines: PosterLine[] = [
    { label: "月份", value: input.month },
    { label: "单量", value: input.orders },
    { label: "分润", value: input.profit },
    { label: "上门单量", value: input.door },
  ];
  for (const store of input.stores) {
    lines.push({ label: `${store.name}分润`, value: store.profit });
  }
  for (const item of OPS_ASSESSMENT) {
    lines.push({ label: item.label, value: "暂无" });
  }
  lines.push({ label: "较差的人", value: "暂无" });
  return lines;
}

export function bindCodeText(code: string): string {
  return `聚成预览绑定码 ${code} 不连接飞书`;
}

export function peopleFromDaily(rows: readonly { person_name: string; store_name: string }[]): { name: string; store: string }[] {
  const seen = new Set<string>();
  const people: { name: string; store: string }[] = [];
  for (const row of rows) {
    const name = row.person_name.trim();
    const store = row.store_name.trim();
    if (!name || isExcludedStore(name) || isExcludedStore(store)) continue;
    const key = `${name}\u0000${store}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({ name, store });
  }
  return people;
}
