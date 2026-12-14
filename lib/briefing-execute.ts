import { shanghaiClock } from "./briefing";
import { loadBriefingFacts } from "./briefing-load";
import {
  composeDaily,
  composeMonth,
  inspectQc,
  inspectShip,
  qcSummary,
  shipSummary,
  type BriefingFacts,
} from "./briefing-facts";
import { NOT_SENT_REASON, sendFeishuText } from "./feishu-send";
import { autoId, describeItem, nextFor, type RunJob, type RunReceipt } from "./briefing-run";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function executeChecked(input: {
  job: RunJob;
  facts: BriefingFacts;
  actual: string;
  elapsedMs: number;
  mode?: RunReceipt["mode"];
  retryIndex?: number;
  now?: Date;
}): Promise<RunReceipt> {
  const mode = input.mode ?? "auto";
  const retryIndex = input.retryIndex ?? 1;
  const id = mode === "auto"
    ? autoId(input.job.date, input.job.itemId, input.job.planned)
    : `${input.job.date}|${input.job.itemId}|${input.job.planned}|${mode}|${retryIndex}`;
  const now = input.now ?? new Date();
  let looked = true;
  let hasProblem = true;
  let note = "";
  let body = "";
  if (input.job.kind === "ship") {
    const inspection = inspectShip(input.facts.orders, now, input.job.thresholdHours ?? 12);
    const summary = shipSummary(inspection, input.job.thresholdHours ?? 12, input.facts.ordersSource);
    looked = inspection.looked;
    hasProblem = summary.hasProblem;
    note = summary.note;
    body = summary.note;
  } else if (input.job.kind === "qc") {
    const inspection = inspectQc(input.facts.qc);
    const summary = qcSummary(inspection, input.facts.month, input.facts.qcSource);
    looked = inspection.looked;
    hasProblem = summary.hasProblem;
    note = summary.note;
    body = summary.note;
  } else {
    body = input.job.itemId === "month" ? composeMonth(input.facts) : composeDaily(input.facts);
    note = body.split("\n")[0] ?? body;
    looked = true;
    hasProblem = true;
  }
  const shouldSend = looked && hasProblem;
  const sent = shouldSend ? await sendFeishuText(body) : { sent: false as const, reason: "" };
  const delivered = sent.sent === true;
  const ok = looked && (delivered || !hasProblem);
  const reason = !looked
    ? note
    : delivered
      ? ""
      : shouldSend
        ? ("reason" in sent ? sent.reason : "") || NOT_SENT_REASON
        : "";
  return {
    id,
    itemId: input.job.itemId,
    item: input.job.item,
    date: input.job.date,
    planned: input.job.planned,
    actual: input.actual,
    ok,
    delivered,
    looked,
    reason,
    note,
    body: delivered ? `${body}\n已发到指定的群。` : body,
    durationMs: Number.isFinite(input.elapsedMs) && input.elapsedMs > 0 ? Math.round(input.elapsedMs) : 0,
    nextAt: nextFor(input.job),
    mode,
  };
}

export async function parseRunRequest(body: unknown, now: Date = new Date(), facts?: BriefingFacts): Promise<{ ok: true; receipt: RunReceipt } | { ok: false; reason: string }> {
  if (!body || typeof body !== "object") return { ok: false, reason: "没有要跑的项目" };
  const row = body as { itemId?: unknown; date?: unknown; planned?: unknown; mode?: unknown; everyMinutes?: unknown; retryIndex?: unknown; thresholdHours?: unknown };
  const itemId = typeof row.itemId === "string" ? row.itemId : "";
  const known = describeItem(itemId);
  if (!known) return { ok: false, reason: "没有这一项" };
  if (typeof row.date !== "string" || !DATE_RE.test(row.date)) return { ok: false, reason: "日期不对" };
  if (typeof row.planned !== "string" || !TIME_RE.test(row.planned)) return { ok: false, reason: "时间不对" };
  const mode = row.mode === "retry" || row.mode === "manual" ? row.mode : "auto";
  const every = typeof row.everyMinutes === "number" && Number.isFinite(row.everyMinutes)
    ? Math.min(120, Math.max(5, Math.round(row.everyMinutes)))
    : known.kind === "briefing"
      ? null
      : 15;
  const threshold = known.kind === "ship"
    ? (typeof row.thresholdHours === "number" && Number.isFinite(row.thresholdHours) ? Math.min(72, Math.max(1, Math.round(row.thresholdHours))) : 12)
    : null;
  const retryIndex = typeof row.retryIndex === "number" && row.retryIndex > 0 ? Math.round(row.retryIndex) : 1;
  const clock = shanghaiClock(now);
  const started = Date.now();
  const receipt = await executeChecked({
    job: {
      itemId,
      item: known.item,
      date: row.date,
      planned: row.planned,
      kind: known.kind,
      everyMinutes: every,
      thresholdHours: threshold,
    },
    facts: facts ?? await loadBriefingFacts(now),
    actual: clock.minute,
    elapsedMs: Math.max(0, Date.now() - started),
    mode,
    retryIndex,
    now,
  });
  if (receipt.delivered) return { ok: false, reason: "这次没有允许发送" };
  if (!receipt.reason.includes("没有发送") && !receipt.note.includes("没有发送") && !receipt.note.includes("读不到")) {
    return { ok: false, reason: "回执没有说明是否发出" };
  }
  return { ok: true, receipt };
}
