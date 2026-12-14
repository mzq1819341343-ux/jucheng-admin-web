import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tickBriefing } from "./briefing-scheduler";

test("the server records a real run without a browser timer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "briefing-"));
  process.env.BRIEFING_STATE_FILE = join(dir, "state.json");
  process.env.BRIEFING_DB_WRITE = "0";
  const now = new Date("2026-12-14T08:05:00Z");
  const first = await tickBriefing(now);
  const briefing = first.created.find((receipt) => receipt.itemId === "first");
  const ship = first.created.find((receipt) => receipt.itemId === "ship");
  assert.ok(briefing);
  assert.ok(ship);
  assert.equal(briefing.delivered, false);
  assert.match(briefing.reason, /没有发送/);
  assert.match(briefing.body, /2026-12-14/);
  assert.match(ship.note, /没法判断/);
  assert.match(ship.note, /没有发送/);
  assert.doesNotMatch(ship.note, /未发货 4 笔/);
  assert.match(briefing.body, /样例/);
  assert.equal(ship.delivered, false);
  const second = await tickBriefing(now);
  assert.equal(second.created.length, 0);
  assert.equal(second.lastTick, "2026-12-14 16:05");
});
