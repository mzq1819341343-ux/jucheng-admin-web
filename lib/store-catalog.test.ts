import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOOR_GROUP_NAME, listOperatingStores, sumOperatingStoreProfit } from "./store-catalog.ts";

const ROSTER = [
  { id: "wanda", name: "石河子万达店" },
  { id: "friendship", name: "石河子友谊商厦店" },
];

describe("operating stores", () => {
  it("keeps the two current stores and drops the door group", () => {
    const stores = listOperatingStores({
      roster: ROSTER,
      metricScopes: ["wanda", "friendship", "combined"],
      dailyNames: ["石河子万达店", "石河子友谊商厦店", DOOR_GROUP_NAME],
      costScopes: ["wanda", "friendship"],
      pinFirst: ["friendship", "wanda"],
    });
    assert.deepEqual(stores.map((store) => store.id), ["friendship", "wanda"]);
    assert.equal(stores.some((store) => store.name === DOOR_GROUP_NAME), false);
  });

  it("adds a store that shows up in daily data without a hardcoded name", () => {
    const stores = listOperatingStores({
      roster: ROSTER,
      dailyNames: ["石河子万达店", "石河子新开店", DOOR_GROUP_NAME],
      pinFirst: ["friendship", "wanda"],
    });
    assert.deepEqual(stores.map((store) => store.name), ["石河子友谊商厦店", "石河子万达店", "石河子新开店"]);
  });

  it("does not show an idle roster store until it has data, but can list it for costs and targets", () => {
    const idle = listOperatingStores({
      roster: [...ROSTER, { id: "north", name: "石河子北店" }],
      metricScopes: ["wanda", "friendship"],
      pinFirst: ["wanda", "friendship"],
    });
    assert.deepEqual(idle.map((store) => store.id), ["wanda", "friendship"]);
    const listed = listOperatingStores({
      roster: [...ROSTER, { id: "north", name: "石河子北店" }, { id: "door", name: DOOR_GROUP_NAME }],
      pinFirst: ["wanda", "friendship"],
      includeIdleRoster: true,
    });
    assert.deepEqual(listed.map((store) => store.id), ["wanda", "friendship", "north"]);
  });

  it("sums every operating store so a new store is not treated as door profit", () => {
    const rows = [
      { scope: "wanda", month: "2026-09", profit: 27111.21 },
      { scope: "friendship", month: "2026-09", profit: 15684.39 },
      { scope: "north", month: "2026-09", profit: 1000 },
      { scope: "combined", month: "2026-09", profit: 50000 },
      { scope: DOOR_GROUP_NAME, month: "2026-09", profit: 800 },
      { scope: "wanda", month: "2026-08", profit: 9 },
    ];
    const stores = listOperatingStores({
      metricScopes: ["wanda", "friendship", "north", "combined", DOOR_GROUP_NAME],
      pinFirst: ["wanda", "friendship"],
    });
    const storeProfit = sumOperatingStoreProfit(rows, "2026-09", stores.map((store) => store.id));
    assert.equal(Math.round(storeProfit * 100) / 100, Math.round((27111.21 + 15684.39 + 1000) * 100) / 100);
    const combined = 50000;
    const door = Math.round((combined - storeProfit) * 100) / 100;
    const oldDoor = Math.round((combined - (27111.21 + 15684.39)) * 100) / 100;
    assert.equal(door, Math.round((oldDoor - 1000) * 100) / 100);
  });
});
