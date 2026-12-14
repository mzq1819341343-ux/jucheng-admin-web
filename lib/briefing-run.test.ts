import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_ALERTS, DEFAULT_SLOTS } from "./briefing";
import { demoFacts } from "./briefing-demo";
import { executeChecked, parseRunRequest } from "./briefing-execute";
import { inspectShip } from "./briefing-facts";
import { sendPermission } from "./feishu-send";
import {
  dueJobs,
  formatDuration,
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
});

test("a due briefing is composed and not marked sent", async () => {
  const now = new Date("2026-12-14T08:10:00Z");
  const facts = demoFacts(now);
  const job = dueJobs({
    slots: DEFAULT_SLOTS,
    alerts: DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: false })),
    receipts: [],
    date: "2026-12-14",
    minute: "18:10",
  })[0];
  const receipt = await executeChecked({ job, facts, actual: "16:10", elapsedMs: 12, now });
  assert.equal(receipt.delivered, false);
  assert.equal(receipt.ok, false);
  assert.match(receipt.reason, /没有发送/);
  assert.match(receipt.body, /2026-12-14 当天经营/);
  assert.match(receipt.body, /2026-12 还没有月度汇总/);
  assert.match(receipt.body, /最近有数的是/);
  assert.equal(receipt.nextAt, "2026-12-15 16:00");
  assert.equal(formatDuration(0), "不到 1 毫秒");
  assert.doesNotMatch(`${receipt.reason}\n${receipt.note}\n${receipt.body}`, /已发送成功/);
});

test("ship overdue count follows the threshold instead of a fixed answer", async () => {
  const now = new Date("2026-12-14T02:07:00Z");
  const facts = demoFacts(now);
  assert.equal(inspectShip(facts.orders, now, 12).overdue.length, facts.stores.length);
  assert.equal(inspectShip(facts.orders, now, 72).overdue.length, 0);
  const ship = dueJobs({
    slots: DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false })),
    alerts: DEFAULT_ALERTS,
    receipts: [],
    date: "2026-12-14",
    minute: "10:07",
  }).find((item) => item.itemId === "ship");
  assert.ok(ship);
  const loud = await executeChecked({ job: ship, facts, actual: "10:07", elapsedMs: 4, now });
  assert.equal(loud.ok, false);
  assert.match(loud.note, /超过 12 小时 2 笔/);
  assert.match(loud.reason, /没有发送/);
  const quietJob = { ...ship, thresholdHours: 72 };
  const quiet = await executeChecked({ job: quietJob, facts, actual: "10:07", elapsedMs: 4, now });
  assert.equal(quiet.ok, true);
  assert.match(quiet.note, /没有要提醒的，所以没有发送/);
  assert.equal(quiet.planned, "10:00");
  assert.equal(quiet.nextAt, "2026-12-14 10:15");
});

test("request runner uses the month of the run and never reports a send", async () => {
  const blocked = sendPermission({});
  assert.equal(blocked.allowed, false);
  const bad = await parseRunRequest({ itemId: "nope", date: "2026-12-14", planned: "16:00" }, new Date("2026-12-14T08:00:00Z"));
  assert.equal(bad.ok, false);
  const good = await parseRunRequest({
    itemId: "qc",
    date: "2026-12-14",
    planned: "11:15",
    mode: "auto",
    everyMinutes: 15,
  }, new Date("2026-12-14T03:16:00Z"));
  assert.equal(good.ok, true);
  if (!good.ok) return;
  assert.equal(good.receipt.delivered, false);
  assert.equal(good.receipt.ok, false);
  assert.match(good.receipt.note, /2026-12/);
  assert.match(good.receipt.note, /有要提醒的/);
  assert.match(good.receipt.reason, /没有发送/);
  assert.equal(good.receipt.actual, "11:16");
  assert.equal(soonestNext(
    DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false })),
    DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: alert.id === "qc" })),
    "2026-12-14",
    "11:16",
  ), "2026-12-14 11:30");
  const source = readFileSync(new URL("./feishu-send.ts", import.meta.url), "utf8");
  const guard = source.indexOf("if (!permission.allowed) return");
  const post = source.indexOf("await fetch(permission.webhook");
  assert.ok(guard > 0 && post > guard);
});
