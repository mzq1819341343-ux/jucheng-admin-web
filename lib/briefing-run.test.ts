import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_ALERTS, DEFAULT_SLOTS } from "./briefing";
import {
  DRY_RUN_NOTE,
  dueJobs,
  executeDryRun,
  formatDuration,
  parseRunRequest,
  releaseToFeishu,
  soonestNext,
} from "./briefing-run";

test("scheduler runs due briefings and only the latest alert slot", () => {
  const alerts = DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: alert.id === "ship" }));
  const jobs = dueJobs({
    slots: DEFAULT_SLOTS,
    alerts,
    receipts: [],
    date: "2026-12-14",
    minute: "16:20",
  });
  assert.deepEqual(jobs.map((job) => `${job.itemId}@${job.planned}`), ["first@16:00", "ship@16:15"]);
  const again = dueJobs({
    slots: DEFAULT_SLOTS,
    alerts,
    receipts: jobs.map((job) => ({ id: `2026-12-14|${job.itemId}|${job.planned}|auto` })),
    date: "2026-12-14",
    minute: "16:20",
  });
  assert.equal(again.length, 0);
  const closed = DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: false }));
  assert.equal(dueJobs({
    slots: DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false })),
    alerts: closed,
    receipts: [],
    date: "2026-12-14",
    minute: "23:00",
  }).length, 0);
});

test("dry run finishes without sending and records the next time", () => {
  assert.equal(releaseToFeishu().sent, false);
  const job = dueJobs({
    slots: DEFAULT_SLOTS,
    alerts: DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: false })),
    receipts: [],
    date: "2026-12-14",
    minute: "18:10",
  })[0];
  const receipt = executeDryRun({ job, actual: "18:10", elapsedMs: 12 });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.reason, "");
  assert.equal(receipt.note, DRY_RUN_NOTE);
  assert.equal(receipt.actual, "18:10");
  assert.equal(receipt.planned, "16:00");
  assert.equal(receipt.durationMs, 12);
  assert.equal(receipt.nextAt, "2026-12-15 16:00");
  assert.equal(formatDuration(0), "不到 1 毫秒");
  const ship = dueJobs({
    slots: DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false })),
    alerts: DEFAULT_ALERTS,
    receipts: [],
    date: "2026-12-14",
    minute: "10:07",
  }).find((item) => item.itemId === "ship");
  assert.ok(ship);
  const quiet = executeDryRun({ job: ship, actual: "10:07", elapsedMs: 4 });
  assert.equal(quiet.ok, true);
  assert.match(quiet.note, /没有超时未发货/);
  assert.match(quiet.note, /未发飞书/);
  assert.equal(quiet.planned, "10:00");
  assert.equal(quiet.nextAt, "2026-12-14 10:15");
  const retry = executeDryRun({ job: ship, actual: "10:08", elapsedMs: 3, mode: "retry", retryIndex: 1 });
  assert.equal(retry.mode, "retry");
  assert.notEqual(retry.id, quiet.id);
  assert.equal(retry.ok, true);
});

test("request runner rejects unknown work and never reports a send", () => {
  const bad = parseRunRequest({ itemId: "nope", date: "2026-12-14", planned: "16:00" }, new Date("2026-12-14T08:00:00Z"));
  assert.equal(bad.ok, false);
  const good = parseRunRequest({
    itemId: "qc",
    date: "2026-12-14",
    planned: "11:15",
    mode: "auto",
    everyMinutes: 15,
  }, new Date("2026-12-14T03:16:00Z"));
  assert.equal(good.ok, true);
  if (!good.ok) return;
  assert.equal(good.receipt.ok, true);
  assert.match(good.receipt.note, /没有质检失误/);
  assert.equal(good.receipt.actual, "11:16");
  assert.equal(soonestNext(
    DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false })),
    DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: alert.id === "qc" })),
    "2026-12-14",
    "11:16",
  ), "2026-12-14 11:30");
  const source = readFileSync(new URL("./briefing-run.ts", import.meta.url), "utf8");
  const route = readFileSync(new URL("../app/api/briefing/run/route.ts", import.meta.url), "utf8");
  assert.equal(/open\.feishu|larksuite|webhook|fetch\(|SUPABASE|service_role/.test(source + route), false);
});
