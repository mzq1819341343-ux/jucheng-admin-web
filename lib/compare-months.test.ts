import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { DetailRow } from "./daily-person-store-sales.ts";
import { money2, pct } from "./format.ts";
import { buildStoreComparison } from "./operating.ts";
import {
  assembleStoreYear,
  compareSalesLabel,
  compareYears,
  dailyMonthHasSales,
  formatCompareSales,
  formatCompletePhrase,
  formatDailyMonthPhrase,
  formatMonthSpan,
  monthsNeedingDailyRead,
  monthsOfYear,
  selectCompareMonth,
  sumCompareCosts,
  sumCompareSales,
  type DailyMonthRead,
} from "./compare-months.ts";

const WANDA = "石河子万达店";
const FRIENDSHIP = "石河子友谊商厦店";
const DOOR = "石河子-聚成云上门组";

const METRICS = [
  ["2026-01", "wanda", 4482.52, null],
  ["2026-02", "wanda", 21575.77, null],
  ["2026-03", "wanda", 31218.73, null],
  ["2026-04", "wanda", 24738.43, null],
  ["2026-05", "wanda", 21818.45, null],
  ["2026-06", "wanda", 26323.87, null],
  ["2026-07", "wanda", 21393.85, null],
  ["2026-08", "wanda", 29172.53, null],
  ["2026-09", "wanda", 27111.21, 3290.59],
  ["2026-01", "friendship", 0, null],
  ["2026-02", "friendship", 35, null],
  ["2026-03", "friendship", 15646.24, null],
  ["2026-04", "friendship", 13486.42, null],
  ["2026-05", "friendship", 14656.58, null],
  ["2026-06", "friendship", 18634.05, null],
  ["2026-07", "friendship", 13797.71, null],
  ["2026-08", "friendship", 15149.57, null],
  ["2026-09", "friendship", 15684.39, 1580.27],
] as const;

function metrics(scope: "wanda" | "friendship") {
  return METRICS.filter((row) => row[1] === scope).map((row) => ({
    month: row[0],
    profit: row[2],
    net_profit_provisional: row[3],
  }));
}

const COSTS = [
  ...["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map(
    (month) => ({ month, scope: "friendship", amount: 7083.33 }),
  ),
  ...["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map(
    (month) => ({ month, scope: "wanda", amount: 4100.04 }),
  ),
  { month: "2026-12", scope: "wanda", amount: 3921.6 },
  { month: "2026-12", scope: "wanda", amount: 588 },
  { month: "2027-01", scope: "wanda", amount: 3921.6 },
];

function row(day: string, store: string, recycle: string, online = "0.00"): DetailRow {
  return {
    day,
    month: day.slice(0, 7),
    person_name: "甲",
    store_name: store,
    recycle_store_amount: recycle,
    recycle_online_amount: online,
    accessories_sales: "0.00",
    n_old_machine: null,
    n_accessories: null,
    updated_at: null,
  };
}

function liveDaily(): Record<string, DailyMonthRead> {
  return {
    "2026-10": { status: "ok", detail: [] },
    "2026-11": {
      status: "ok",
      detail: [
        row("2026-11-01", WANDA, "100000.50", "259395.00"),
        row("2026-11-02", WANDA, "70756.50", "0.00"),
        row("2026-11-03", FRIENDSHIP, "68215.00", "336424.00"),
        row("2026-11-04", DOOR, "99999.00", "1.00"),
      ],
    },
    "2026-12": {
      status: "ok",
      detail: [
        row("2026-12-01", WANDA, "30000.00", "60760.00"),
        row("2026-12-11", WANDA, "31318.00", "0.00"),
        row("2026-12-02", FRIENDSHIP, "20068.00", "50717.00"),
        row("2026-12-03", DOOR, "0.00", "21555.00"),
        row("2026-12-04", DOOR, "99999.00", "0.00"),
      ],
    },
  };
}

describe("compare year and month", () => {
  const metricMonths = [...new Set(METRICS.map((row) => row[0]))];

  it("lists only years that already have monthly metrics, then all twelve months", () => {
    assert.deepEqual(compareYears(metricMonths), ["2026"]);
    assert.deepEqual(compareYears([...metricMonths, "2027-01"]), ["2026", "2027"]);
    assert.equal(monthsOfYear("2026").length, 12);
    assert.equal(monthsOfYear("2026")[0], "2026-01");
    assert.equal(monthsOfYear("2026")[11], "2026-12");
    assert.deepEqual(monthsNeedingDailyRead(metricMonths), ["2026-10", "2026-11", "2026-12"]);
  });

  it("opens on the latest month that has sales, and still honors an explicit month", () => {
    const gaps = monthsNeedingDailyRead(metricMonths);
    const daily = liveDaily();
    const names = [WANDA, FRIENDSHIP];
    const dailySalesMonths = gaps.filter((month) => dailyMonthHasSales(daily[month], names));
    assert.deepEqual(dailySalesMonths, ["2026-11", "2026-12"]);
    assert.deepEqual(
      selectCompareMonth({ metricMonths, dailySalesMonths, monthParam: null, yearParam: null }),
      { year: "2026", month: "2026-12" },
    );
    assert.deepEqual(
      selectCompareMonth({ metricMonths, dailySalesMonths, monthParam: "2026-10", yearParam: null }),
      { year: "2026", month: "2026-10" },
    );
    assert.deepEqual(
      selectCompareMonth({ metricMonths, dailySalesMonths, monthParam: "2026-09", yearParam: null }),
      { year: "2026", month: "2026-09" },
    );
    assert.deepEqual(
      selectCompareMonth({ metricMonths, dailySalesMonths, monthParam: "2027-01", yearParam: "2026" }),
      { year: "2026", month: "2026-12" },
    );
    assert.deepEqual(
      selectCompareMonth({ metricMonths, dailySalesMonths: [], monthParam: null, yearParam: null }),
      { year: "2026", month: "2026-09" },
    );
    assert.equal(dailyMonthHasSales({ status: "ok", detail: [row("2026-12-01", DOOR, "10.00")] }, names), false);
    assert.equal(dailyMonthHasSales({ status: "ok", detail: [row("2026-12-01", WANDA, "0.00")] }, names), false);
  });

  it("grows years from daily rows, store costs, and the Shanghai calendar year", () => {
    assert.deepEqual(
      compareYears({ metricMonths: [], dailyMonths: ["2028-02"], costMonths: ["2027-11"], calendarYear: "2026" }),
      ["2026", "2028"],
    );
    assert.deepEqual(
      compareYears({ metricMonths: [], costMonths: ["2026-12", "2027-01"], calendarYear: "2026" }),
      ["2026"],
    );
    assert.deepEqual(
      monthsNeedingDailyRead(["2026-01", "2026-09"], ["2026"], {
        storeMonths: [["2026-01", "2026-09"], []],
        throughMonth: "2026-12",
      }).slice(0, 2),
      ["2026-01", "2026-02"],
    );
    assert.deepEqual(
      monthsNeedingDailyRead(["2026-01"], ["2026", "2027"], { throughMonth: "2026-12" }).includes("2027-01"),
      false,
    );
    assert.deepEqual(compareYears({ metricMonths: [], calendarYear: "2029" }), ["2029"]);
    assert.deepEqual(compareYears(["2028"], "2026"), ["2026", "2028"]);
    assert.deepEqual(
      monthsNeedingDailyRead([], ["2027"]),
      monthsOfYear("2027"),
    );
    assert.deepEqual(
      selectCompareMonth({
        metricMonths,
        dailySalesMonths: [],
        calendarYear: "2028",
        monthParam: "2028-04",
        yearParam: null,
      }),
      { year: "2028", month: "2028-04" },
    );
    assert.deepEqual(
      selectCompareMonth({
        metricMonths: [],
        dailySalesMonths: ["2027-03"],
        costMonths: [],
        calendarYear: "2026",
        monthParam: null,
        yearParam: null,
      }),
      { year: "2027", month: "2027-03" },
    );
    assert.deepEqual(
      selectCompareMonth({
        metricMonths: [],
        dailySalesMonths: [],
        costMonths: ["2028-02"],
        calendarYear: "2026",
        monthParam: "2028-02",
        yearParam: null,
      }),
      { year: "2026", month: "2026-01" },
    );
    assert.deepEqual(
      selectCompareMonth({
        metricMonths: [],
        dailySalesMonths: ["2028-02"],
        calendarYear: "2026",
        monthParam: "2028-02",
        yearParam: null,
      }),
      { year: "2028", month: "2028-02" },
    );
  });

  it("writes month copy from the months that actually exist", () => {
    assert.equal(formatMonthSpan(["2026-01", "2026-02", "2026-03", "2026-09"]), "2026-01~03、2026-09");
    assert.equal(formatMonthSpan(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]), "2026-01~09");
    assert.equal(formatDailyMonthPhrase(["2026-11", "2026-12"]), "11、12 月");
    assert.equal(formatDailyMonthPhrase(["2026-12", "2027-01"]), "2026-12、2027-01");
    assert.equal(formatCompletePhrase(["2026-09"]), "目前只有 2026-09 完整");
    assert.equal(formatCompletePhrase([]), "暂无完整口径月份");
    assert.equal(formatCompletePhrase(["2026-09", "2027-01"]), "完整口径月份：2026-09、2027-01");
  });
});

describe("compare store cells", () => {
  const daily = liveDaily();

  it("keeps January through September on the monthly profit, including a stored zero", () => {
    const friendship = assembleStoreYear({
      scope: "friendship",
      storeName: FRIENDSHIP,
      metrics: metrics("friendship"),
      storeCosts: COSTS,
      year: "2026",
      daily: {
        ...daily,
        "2026-09": { status: "ok", detail: [row("2026-09-01", FRIENDSHIP, "999999.00")] },
      },
    });
    const january = friendship[0];
    assert.equal(january.month, "2026-01");
    assert.deepEqual(formatCompareSales(january.sales, "card", "x"), { text: "0", numeric: true });
    assert.deepEqual(formatCompareSales(january.sales, "table", "x"), { text: "0.00", numeric: true });
    assert.equal(compareSalesLabel(january.sales), "当月分润");

    const september = friendship[8];
    const fromMetrics = buildStoreComparison({
      metrics: metrics("friendship"),
      storeCosts: COSTS,
      scope: "friendship",
    }).find((row) => row.month === "2026-09");
    assert.ok(fromMetrics);
    assert.equal(september.sales.kind, "metric");
    assert.equal(september.storeCosts, fromMetrics.storeCosts);
    assert.equal(september.netAfterCosts, fromMetrics.netAfterCosts);
    assert.equal(september.profitMargin, fromMetrics.profitMargin);
    assert.deepEqual(formatCompareSales(september.sales, "card", "x"), { text: "15,684", numeric: true });
    assert.deepEqual(formatCompareSales(september.sales, "table", "x"), { text: "15,684.39", numeric: true });
    assert.equal(money2(september.storeCosts), "7,083.33");
    assert.equal(money2(september.netAfterCosts), "-5,503.06");
    assert.equal(pct(september.profitMargin), "-35.1%");

    const wanda = assembleStoreYear({
      scope: "wanda",
      storeName: WANDA,
      metrics: metrics("wanda"),
      storeCosts: COSTS,
      year: "2026",
      daily,
    })[8];
    assert.deepEqual(formatCompareSales(wanda.sales, "card", "x"), { text: "27,111", numeric: true });
    assert.deepEqual(formatCompareSales(wanda.sales, "table", "x"), { text: "27,111.21", numeric: true });
    assert.equal(money2(wanda.storeCosts), "4,100.04");
    assert.equal(money2(wanda.netAfterCosts), "-809.45");
    assert.equal(pct(wanda.profitMargin), "-3.0%");
  });

  it("uses daily store recycle for November and December, and leaves October empty", () => {
    const wanda = assembleStoreYear({
      scope: "wanda",
      storeName: WANDA,
      metrics: metrics("wanda"),
      storeCosts: COSTS,
      year: "2026",
      daily,
    });
    const friendship = assembleStoreYear({
      scope: "friendship",
      storeName: FRIENDSHIP,
      metrics: metrics("friendship"),
      storeCosts: COSTS,
      year: "2026",
      daily,
    });
    const octoberW = wanda[9];
    const octoberF = friendship[9];
    assert.equal(compareSalesLabel(octoberW.sales), "门店回收");
    assert.deepEqual(formatCompareSales(octoberW.sales, "card", "x"), { text: "暂无", numeric: false });
    assert.deepEqual(formatCompareSales(octoberF.sales, "table", "x"), { text: "暂无", numeric: false });
    assert.equal(money2(octoberW.storeCosts), "4,100.04");
    assert.equal(money2(octoberF.storeCosts), "7,083.33");
    assert.equal(octoberW.netAfterCosts, null);
    assert.equal(octoberW.profitMargin, null);

    assert.deepEqual(formatCompareSales(wanda[10].sales, "card", "x"), { text: "170,757.00", numeric: true });
    assert.deepEqual(formatCompareSales(friendship[10].sales, "table", "x"), { text: "68,215.00", numeric: true });
    assert.equal(wanda[10].netAfterCosts, null);
    assert.equal(friendship[10].profitMargin, null);
    assert.equal(money2(wanda[10].storeCosts), "4,100.04");

    assert.deepEqual(formatCompareSales(wanda[11].sales, "card", "x"), { text: "61,318.00", numeric: true });
    assert.deepEqual(formatCompareSales(friendship[11].sales, "card", "x"), { text: "20,068.00", numeric: true });
    assert.equal(money2(wanda[11].storeCosts), "4,509.60");
    assert.equal(money2(friendship[11].storeCosts), "7,083.33");
    assert.equal(wanda[11].netAfterCosts, null);
    assert.equal(wanda[11].profitMargin, null);

    const metricSum = metrics("wanda").reduce((sum, row) => sum + (row.profit ?? 0), 0);
    const mixed = sumCompareSales(wanda.map((cell) => cell.sales));
    assert.equal(mixed.profit, Math.round(metricSum * 100) / 100);
    assert.equal(mixed.recycle, Math.round((170757 + 61318) * 100) / 100);
    assert.notEqual(mixed.profit, Math.round((metricSum + 170757 + 61318) * 100) / 100);
    assert.equal(
      sumCompareSales(wanda.slice(0, 9).map((cell) => cell.sales)).profit,
      Math.round(metricSum * 100) / 100,
    );
    assert.equal(money2(sumCompareCosts(wanda)), money2(11 * 4100.04 + 4509.6));
    assert.equal(money2(sumCompareCosts(friendship)), money2(11 * 7083.33));
  });

  it("does not turn a failed or skipped daily read into 暂无 or zero", () => {
    const failed = assembleStoreYear({
      scope: "wanda",
      storeName: WANDA,
      metrics: metrics("wanda"),
      storeCosts: COSTS,
      year: "2026",
      daily: {
        "2026-10": { status: "unavailable" },
        "2026-11": { status: "skipped" },
        "2026-12": { status: "ok", detail: [row("2026-12-01", WANDA, "0.00", "50.00")] },
      },
    });
    assert.deepEqual(formatCompareSales(failed[9].sales, "card", "暂时读不到"), { text: "暂时读不到", numeric: false });
    assert.deepEqual(formatCompareSales(failed[10].sales, "table", "仅老板可看"), { text: "仅老板可看", numeric: false });
    assert.deepEqual(formatCompareSales(failed[11].sales, "card", "x"), { text: "暂无", numeric: false });
    assert.deepEqual(sumCompareSales([failed[9].sales, failed[10].sales, failed[11].sales]), { profit: null, recycle: null });
  });
});

describe("compare page source", () => {
  it("reads daily totals through the shared owner reader and leaves the overview page alone", () => {
    const lib = readFileSync(new URL("./compare-months.ts", import.meta.url), "utf8");
    const loader = readFileSync(new URL("./compare-load.ts", import.meta.url), "utf8");
    const page = readFileSync(new URL("../app/(console)/business/aihuishou/compare/page.tsx", import.meta.url), "utf8");
    const overview = readFileSync(new URL("../app/(console)/page.tsx", import.meta.url), "utf8");
    assert.match(lib, /presentDailySales/);
    assert.match(loader, /readDailySalesForOwner/);
    assert.match(page, /loadGapDaily/);
    assert.match(page, /compare-filter-label">年份/);
    assert.match(page, /compare-filter-label">月份/);
    assert.match(page, /多店对比/);
    assert.equal(lib.includes("ALLOW_EMPLOYEE_DRAFT_WRITE"), false);
    assert.equal(lib.includes("salary_realtime"), false);
    assert.equal(page.includes("ALLOW_EMPLOYEE_DRAFT_WRITE"), false);
    assert.equal(overview.includes("compare-months"), false);
    assert.equal(overview.includes("assembleStoreYear"), false);
  });
});
