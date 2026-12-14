/**
 * 开关和回执。公司库的表还是草案，默认不写库。
 * 预览服务用本机临时文件记住这一次，页面上会说明换电脑看不到。
 */

import { readFileSync, writeFileSync } from "node:fs";
import { cleanGroupName, DEFAULT_ALERTS, DEFAULT_SLOTS, sanitizeAlerts, sanitizeSlots, type AlertRule, type BriefingSlot } from "./briefing";
import { isRunReceipt, type RunReceipt } from "./briefing-run";
import { createServiceRoleClient } from "./supabase/service";

export const PERSIST_MISSING = "公司库里还没有这些表，开关和回执只留在这台预览服务上，换一台电脑看不到。";

export interface DeskState {
  slots: BriefingSlot[];
  alerts: AlertRule[];
  groupName: string;
  receipts: RunReceipt[];
  lastTick: string | null;
}

export interface PersistResult {
  persisted: boolean;
  persistReason: string;
}

function filePath(): string {
  return process.env.BRIEFING_STATE_FILE || "/tmp/jucheng-briefing-state.json";
}

export function emptyDesk(): DeskState {
  return {
    slots: DEFAULT_SLOTS.map((slot) => ({ ...slot })),
    alerts: DEFAULT_ALERTS.map((rule) => ({ ...rule })),
    groupName: "",
    receipts: [],
    lastTick: null,
  };
}

export function readDesk(): DeskState {
  try {
    const data = JSON.parse(readFileSync(/*turbopackIgnore: true*/ filePath(), "utf8")) as Partial<DeskState>;
    return {
      slots: sanitizeSlots(data.slots),
      alerts: sanitizeAlerts(data.alerts),
      groupName: cleanGroupName(typeof data.groupName === "string" ? data.groupName : ""),
      receipts: Array.isArray(data.receipts) ? data.receipts.filter(isRunReceipt).slice(-120) : [],
      lastTick: typeof data.lastTick === "string" ? data.lastTick : null,
    };
  } catch {
    return emptyDesk();
  }
}

function writeFile(state: DeskState) {
  writeFileSync(/*turbopackIgnore: true*/ filePath(), JSON.stringify(state));
}

export function mergeReceipts(current: RunReceipt[], extra: RunReceipt[]): RunReceipt[] {
  const seen = new Set(current.map((receipt) => receipt.id));
  const next = [...current];
  for (const receipt of extra) {
    if (seen.has(receipt.id) || !isRunReceipt(receipt)) continue;
    seen.add(receipt.id);
    next.push(receipt);
  }
  return next.slice(-120);
}

export async function saveDesk(state: DeskState): Promise<PersistResult> {
  writeFile(state);
  if (process.env.BRIEFING_DB_WRITE !== "1") {
    return { persisted: false, persistReason: PERSIST_MISSING };
  }
  const client = createServiceRoleClient();
  if (!client) return { persisted: false, persistReason: "没有库连接，没有写入公司库。" };
  const savedAt = new Date().toISOString();
  const settings = await client.from("briefing_settings").upsert({
    id: "default",
    slots: state.slots,
    alerts: state.alerts,
    group_name: state.groupName,
    updated_at: savedAt,
  });
  if (settings.error) return { persisted: false, persistReason: "库里还没有存放开关的表，没有写成已保存。" };
  if (state.receipts.length > 0) {
    const runs = await client.from("briefing_runs").upsert(state.receipts.slice(-120).map((receipt) => ({
      id: receipt.id,
      item_id: receipt.itemId,
      item: receipt.item,
      run_date: receipt.date,
      planned: receipt.planned,
      actual: receipt.actual,
      ok: receipt.ok,
      delivered: receipt.delivered,
      looked: receipt.looked,
      reason: receipt.reason,
      note: receipt.note,
      body: receipt.body,
      next_at: receipt.nextAt,
      mode: receipt.mode,
      duration_ms: receipt.durationMs,
      created_at: savedAt,
    })));
    if (runs.error) return { persisted: false, persistReason: "库里还没有存放回执的表，没有写成已保存。" };
  }
  return { persisted: true, persistReason: "" };
}
