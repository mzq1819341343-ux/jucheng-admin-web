import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ALERTS,
  DEFAULT_SLOTS,
  FEISHU_SEND_ENABLED,
  OPS_ASSESSMENT,
  PREVIEW_HOLD_REASON,
  alertStatus,
  assessmentMonth,
  attemptSend,
  bindCodeText,
  briefingGlance,
  cleanGroupName,
  dueRecords,
  opsAssessment,
  peopleFromDaily,
  posterLines,
  reconcileStores,
  retryRecord,
  sanitizeAlerts,
  sanitizeSlots,
} from "./briefing";

test("defaults match the confirmed times and switches", () => {
  assert.equal(FEISHU_SEND_ENABLED, false);
  assert.deepEqual(
    DEFAULT_SLOTS.map((slot) => [slot.label, slot.time, slot.enabled]),
    [
      ["第一次通报", "16:00", true],
      ["第二次通报", "18:00", true],
      ["第三次通报", "20:00", true],
      ["每日经营月报", "11:30", false],
    ],
  );
  assert.equal(DEFAULT_ALERTS[0].everyMinutes, 15);
  assert.equal(DEFAULT_ALERTS[0].thresholdHours, 12);
  assert.equal(DEFAULT_ALERTS[0].enabled, true);
  assert.equal(DEFAULT_ALERTS[1].everyMinutes, 15);
  assert.equal(DEFAULT_ALERTS[1].enabled, false);
});

test("send stays closed and retry cannot succeed", () => {
  const held = attemptSend();
  assert.equal(held.ok, false);
  assert.equal(held.reason, PREVIEW_HOLD_REASON);
  const due = dueRecords(DEFAULT_SLOTS, [], "2026-12-14", "18:10");
  assert.deepEqual(due.map((row) => row.label), ["第一次通报", "第二次通报"]);
  assert.equal(due.every((row) => row.ok === false && row.actual == null && row.reason === PREVIEW_HOLD_REASON), true);
  const again = retryRecord(due[0], due);
  assert.equal(again.ok, false);
  assert.equal(again.reason, PREVIEW_HOLD_REASON);
  assert.equal(again.kind, "retry");
  const twice = dueRecords(DEFAULT_SLOTS, due, "2026-12-14", "21:00");
  assert.deepEqual(twice.map((row) => row.label), ["第三次通报"]);
});

test("future and closed slots do not create records", () => {
  assert.equal(dueRecords(DEFAULT_SLOTS, [], "2026-12-14", "10:00").length, 0);
  const closed = DEFAULT_SLOTS.map((slot) => ({ ...slot, enabled: false }));
  assert.equal(dueRecords(closed, [], "2026-12-14", "23:00").length, 0);
});

test("glance tells the boss whether today ran", () => {
  const closedAlerts = DEFAULT_ALERTS.map((alert) => ({ ...alert, enabled: false }));
  const early = briefingGlance({
    groupName: "",
    slots: DEFAULT_SLOTS,
    alerts: closedAlerts,
    receipts: [],
    pending: 0,
    date: "2026-12-14",
    minute: "09:00",
  });
  assert.equal(early.group, "还没绑上");
  assert.equal(early.today, "还没到点");
  assert.equal(early.failures, 0);
  const waiting = briefingGlance({
    groupName: "经营群",
    slots: DEFAULT_SLOTS,
    alerts: closedAlerts,
    receipts: [],
    pending: 1,
    date: "2026-12-14",
    minute: "16:05",
  });
  assert.equal(waiting.today, "到点了，还没跑");
  const ran = briefingGlance({
    groupName: "经营群",
    slots: DEFAULT_SLOTS,
    alerts: closedAlerts,
    receipts: [{ date: "2026-12-14", ok: true }],
    pending: 0,
    date: "2026-12-14",
    minute: "16:05",
  });
  assert.equal(ran.group, "记下了「经营群」，还没连上飞书");
  assert.equal(ran.today, "今天已跑");
  assert.equal(ran.failures, 0);
  const failed = briefingGlance({
    groupName: "",
    slots: DEFAULT_SLOTS,
    alerts: closedAlerts,
    receipts: [{ date: "2026-12-14", ok: false }],
    pending: 0,
    date: "2026-12-14",
    minute: "16:05",
  });
  assert.equal(failed.today, "有失败");
  assert.equal(failed.failures, 1);
});

test("bad times fall back and links are not kept as a group name", () => {
  const slots = sanitizeSlots([{ id: "first", time: "25:99", enabled: false }, { id: "month", time: "09:15", enabled: true }]);
  assert.equal(slots[0].time, "16:00");
  assert.equal(slots[0].enabled, true);
  assert.equal(slots[3].time, "09:15");
  assert.equal(slots[3].enabled, true);
  assert.equal(cleanGroupName("https://example.com/hook/secret"), "");
  const alerts = sanitizeAlerts([{ id: "ship", everyMinutes: 1, thresholdHours: 99, enabled: false }]);
  assert.equal(alerts[0].everyMinutes, 5);
  assert.equal(alerts[0].thresholdHours, 72);
  assert.equal(alerts[0].enabled, false);
  assert.match(alertStatus(alerts[0]), /已关闭/);
  assert.match(alertStatus(DEFAULT_ALERTS[0]), /超过 12 小时还没发货才提醒/);
  assert.match(alertStatus({ ...DEFAULT_ALERTS[1], enabled: true }), /有金额才提醒/);
});

test("store check finds missing and stray stores without a fixed list", () => {
  const registered = [
    { id: "wanda", name: "石河子万达店" },
    { id: "friendship", name: "石河子友谊商厦店" },
    { id: "new-shop", name: "新开的店" },
  ];
  const result = reconcileStores(registered, [
    { id: "wanda" },
    { name: "石河子友谊商厦店" },
    { name: "石河子-聚成云上门组" },
    { name: "另一家店" },
  ]);
  assert.deepEqual(result.matched.map((store) => store.id), ["wanda", "friendship"]);
  assert.deepEqual(result.missing.map((store) => store.name), ["新开的店"]);
  assert.deepEqual(result.stray, ["另一家店"]);
});

test("ops assessment never invents the five missing metrics", () => {
  const month = assessmentMonth("2025", "2026-12", ["2025-03", "2025-11", "2026-01"]);
  assert.equal(month, "2025-11");
  assert.equal(assessmentMonth("2026", "2026-12", []), "2026-12");
  const people = peopleFromDaily([
    { person_name: "甲", store_name: "石河子万达店" },
    { person_name: "甲", store_name: "石河子万达店" },
    { person_name: "乙", store_name: "石河子-聚成云上门组" },
  ]);
  const ops = opsAssessment(people);
  assert.equal(ops.rows.length, 1);
  assert.deepEqual(ops.missing, OPS_ASSESSMENT.map((item) => item.label));
  assert.deepEqual(ops.weak, []);
  assert.deepEqual(Object.values(ops.rows[0].values), [null, null, null, null, null]);
  const lines = posterLines({
    month: "2026-12",
    orders: "1",
    profit: "2.00 元",
    door: "3",
    stores: [{ name: "新开的店", profit: "4.00 元" }],
  });
  for (const label of ["成交率", "企微回复", "交付添加", "拉新", "离店", "较差的人"]) {
    assert.equal(lines.find((line) => line.label === label)?.value, "暂无");
  }
  assert.equal(lines.some((line) => /\d+%/.test(line.value) && line.label !== "月份"), false);
  assert.match(bindCodeText("12345678"), /不连接飞书/);
});
