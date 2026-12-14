/**
 * 后台到点执行。页面关着也会跑，只要这台服务进程还在。
 */

import { loadBriefingFacts } from "./briefing-load";
import { executeChecked } from "./briefing-execute";
import { shanghaiClock } from "./briefing";
import { dueJobs, manualJobs, type RunReceipt } from "./briefing-run";
import { mergeReceipts, readDesk, saveDesk, type DeskState } from "./briefing-store";

let ticking = false;

async function runJobs(jobs: ReturnType<typeof dueJobs>, now: Date, mode: RunReceipt["mode"], prior: number): Promise<RunReceipt[]> {
  const facts = await loadBriefingFacts(now);
  const clock = shanghaiClock(now);
  const created: RunReceipt[] = [];
  let index = prior;
  for (const job of jobs) {
    index += 1;
    const started = Date.now();
    created.push(await executeChecked({
      job,
      facts,
      actual: clock.minute,
      elapsedMs: Date.now() - started,
      mode,
      retryIndex: index,
      now,
    }));
  }
  return created;
}

export async function tickBriefing(now: Date = new Date()): Promise<{ created: RunReceipt[]; lastTick: string }> {
  if (ticking) {
    const current = readDesk();
    return { created: [], lastTick: current.lastTick ?? "" };
  }
  ticking = true;
  try {
    const desk = readDesk();
    const clock = shanghaiClock(now);
    const jobs = dueJobs({
      slots: desk.slots,
      alerts: desk.alerts,
      receipts: desk.receipts,
      date: clock.date,
      minute: clock.minute,
    });
    const created = await runJobs(jobs, now, "auto", 0);
    const next: DeskState = {
      ...desk,
      receipts: mergeReceipts(desk.receipts, created),
      lastTick: `${clock.date} ${clock.minute}`,
    };
    await saveDesk(next);
    return { created, lastTick: next.lastTick ?? `${clock.date} ${clock.minute}` };
  } finally {
    ticking = false;
  }
}

export async function runManual(now: Date = new Date()): Promise<RunReceipt[]> {
  const desk = readDesk();
  const clock = shanghaiClock(now);
  const jobs = manualJobs(desk.slots, desk.alerts, clock.date, clock.minute);
  const prior = desk.receipts.filter((receipt) => receipt.mode === "manual" && receipt.date === clock.date).length;
  const created = await runJobs(jobs, now, "manual", prior);
  await saveDesk({
    ...desk,
    receipts: mergeReceipts(desk.receipts, created),
    lastTick: `${clock.date} ${clock.minute}`,
  });
  return created;
}

export async function rememberReceipt(receipt: RunReceipt): Promise<void> {
  const desk = readDesk();
  const clock = shanghaiClock();
  await saveDesk({
    ...desk,
    receipts: mergeReceipts(desk.receipts, [receipt]),
    lastTick: desk.lastTick ?? `${clock.date} ${clock.minute}`,
  });
}

export function startBriefingScheduler() {
  const marker = globalThis as { __juchengBriefing?: boolean };
  if (marker.__juchengBriefing) return;
  marker.__juchengBriefing = true;
  const timer = setInterval(() => {
    void tickBriefing();
  }, 20_000);
  timer.unref?.();
  void tickBriefing();
}
