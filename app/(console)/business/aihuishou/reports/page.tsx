import { Suspense } from "react";
import Link from "next/link";
import { KpiValue } from "@/components/KpiCard";
import { SectionSkeleton } from "@/components/PageSkeleton";
import { getCurrentUser, getMetrics, getStoreMetrics, canSeeSensitive, getStoreCosts, getExpenseOperatingInput, storeCostsTotalForMonth, describeMonthCosts, getSiteTargets, getStores, realMode, type SiteTargetMetric } from "@/lib/data";
import { TARGET_METRIC_LABEL, buildTargetReviewRows } from "@/lib/targets";
import MonthlyTargetCard from "@/components/MonthlyTargetCard";
import TargetReviewExport from "@/components/TargetReviewExport";
import { buildOperatingMetrics, coverageRange } from "@/lib/operating";
import { money, money2, int, pct } from "@/lib/format";
import {
  assembleStoreYear,
  compareUnavailableText,
  compareYears,
  dailyMonthHasSales,
  formatCompareSales,
  formatCompletePhrase,
  formatDailyMonthPhrase,
  formatMonthSpan,
  monthsNeedingDailyRead,
  monthsOfYear,
  sumCompareCosts,
  sumCompareSales,
  type CompareCell,
} from "@/lib/compare-months";
import { dailyNamesFromReads, loadGapDaily } from "@/lib/compare-load";
import { readDailySalesForOwner, readDailyYearsForOwner } from "@/lib/daily-person-store-sales";
import { assessmentMonth, opsAssessment, peopleFromDaily, posterLines } from "@/lib/briefing";
import OpsAssessment from "@/components/OpsAssessment";
import ReportPosterButton from "@/components/ReportPosterButton";
import { shanghaiYearMonth } from "@/lib/salary-realtime";
import { STORE_LABEL } from "@/lib/stores";
import { isExcludedStore, listOperatingStores } from "@/lib/store-catalog";

export const dynamic = "force-dynamic";

export default function AihuishouReportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  return (
    <main className="container">
      <h1 className="page-title">爱回收报表</h1>
      <Suspense fallback={<SectionSkeleton />}>
        <ReportsBody searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ReportsBody({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await getCurrentUser();
  const sensitive = canSeeSensitive(user.role);
  // 指令133 A2 瀑布：六路取数互相独立（只依赖 user / sensitive），由串行 6 层改 Promise.all 一层；
  // 取数条件与角色口径逐条不变（非敏感角色仍走空数组占位，不发查询）。
  const [combined, costs, expenseInput, siteTargets, storeMetrics, dbStores] = await Promise.all([
    getMetrics("combined", user.role),
    sensitive ? getStoreCosts(user) : Promise.resolve([]),
    sensitive ? getExpenseOperatingInput(user) : Promise.resolve([]),
    sensitive ? getSiteTargets(user) : Promise.resolve([]),
    getStoreMetrics(user.role),
    getStores(user),
  ]);

  const rows = combined.rows;
  const tOrders = rows.reduce((s, r) => s + (r.orders ?? 0), 0);
  const tProfit = rows.reduce((s, r) => s + (r.profit ?? 0), 0);
  const tDoor = rows.reduce((s, r) => s + (r.door_orders ?? 0), 0);
  const tWage = rows.reduce((s, r) => s + (r.wage_cost ?? 0), 0);
  // 指令41/42/44：经营指标统一走 lib/operating 单一核算函数（costs / expenseInput 已在页首并行取回）。
  const operating = buildOperatingMetrics({ metrics: rows, storeCosts: costs, expenses: expenseInput });
  const operatingByMonth = new Map(operating.months.map((m) => [m.month, m]));
  const completeMonth = operating.latestComplete?.month ?? null;
  const completeMonths = operating.months.filter((month) => month.companyNetProfit !== null).map((month) => month.month);
  const completePhrase = formatCompletePhrase(completeMonths);
  const metricSpan = formatMonthSpan(rows.map((row) => row.month));
  const sepCostTotal = completeMonth ? storeCostsTotalForMonth(costs, completeMonth) : 0;
  const sepCostDesc = completeMonth ? describeMonthCosts(costs, completeMonth) : null;
  const sepOp = completeMonth ? operatingByMonth.get(completeMonth) : undefined;
  const sepNetBase = sepOp?.baseNetProfit ?? null;
  const sepNetAdjusted = sepOp?.storeNetProfit ?? null;
  const totalExpense = operating.months.reduce((s, m) => s + m.expenseTotal, 0);
  const compareMetricMonths = [...new Set(storeMetrics.rows.map((row) => row.month))].sort();
  const realOwner = user.role === "owner" && realMode(user);
  const calendarMonth = shanghaiYearMonth();
  const calendarYear = calendarMonth.slice(0, 4);
  const dailyYearRead = realOwner ? await readDailyYearsForOwner({ role: user.role }) : null;
  const compareYearsInData = compareYears({
    metricMonths: compareMetricMonths,
    dailyMonths: dailyYearRead && dailyYearRead.ok ? dailyYearRead.years : [],
    costMonths: costs.map((cost) => cost.month),
    calendarYear,
  });
  const rosterIds = (dbStores.length > 0 ? dbStores : [
    { id: "wanda", name: STORE_LABEL.wanda },
    { id: "friendship", name: STORE_LABEL.friendship },
  ]).map((store) => store.id);
  const knownIds = [...new Set([...rosterIds, ...storeMetrics.rows.map((row) => row.scope)])].filter((id) => !isExcludedStore(id));
  const storeMonths = knownIds.map((id) => storeMetrics.rows.filter((row) => row.scope === id).map((row) => row.month));
  const compareGaps = monthsNeedingDailyRead(compareMetricMonths, compareYearsInData, {
    storeMonths,
    throughMonth: calendarMonth,
  });
  const compareDaily = await loadGapDaily({
    role: realOwner ? user.role : null,
    months: compareGaps,
  });
  const compareStores = listOperatingStores({
    roster: dbStores.length > 0 ? dbStores : [
      { id: "wanda", name: STORE_LABEL.wanda },
      { id: "friendship", name: STORE_LABEL.friendship },
    ],
    metricScopes: storeMetrics.rows.map((row) => row.scope),
    dailyNames: dailyNamesFromReads(compareDaily),
    costScopes: costs.map((cost) => cost.scope),
    pinFirst: ["wanda", "friendship"],
  });
  const compareDailyMonths = compareGaps.filter((month) =>
    dailyMonthHasSales(compareDaily[month], compareStores.map((store) => store.name)),
  );
  const params = await searchParams;
  const focusMonth = params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : null;
  const selectedYear = params.year && compareYearsInData.includes(params.year)
    ? params.year
    : focusMonth && compareYearsInData.includes(focusMonth.slice(0, 4))
      ? focusMonth.slice(0, 4)
      : compareYearsInData[compareYearsInData.length - 1] ?? calendarYear;
  const compareMonths = monthsOfYear(selectedYear);
  const compareBoards = compareStores.map((store) => ({
    store,
    cells: assembleStoreYear({
      scope: store.id,
      storeName: store.name,
      metrics: storeMetrics.rows.filter((row) => row.scope === store.id),
      storeCosts: costs,
      year: selectedYear,
      daily: compareDaily,
    }),
  }));
  const compareUnavailable = compareUnavailableText(user);
  // 目标达成复盘仍只读 site_targets（全站月目标）。总览人×店×月目标在
  // monthly_sales_targets，不从这张表回写，也不再把两处说成同一份数据。
  // 实际走经营核算口径：分润/单量取两店合计月度汇总，公司口径净利仅完整
  // 口径月份有值（operating.companyNetProfit），其余月份标「待核算」不冒数；
  // 未设目标的月份标「未设定」。整节仅敏感角色渲染（店员不渲染，见 audit-staff）。
  // 行计算在 lib/targets.ts，页面表格与 CSV 导出共用同一份行数据。
  const companyNetMap: Record<string, number | null> = {};
  for (const m of operating.months) companyNetMap[m.month] = m.companyNetProfit;
  const showRevenueMargin = operating.months.some((month) => month.revenueMargin != null);
  const opsMonth = assessmentMonth(selectedYear, calendarMonth, rows.map((row) => row.month));
  const opsDaily = realOwner ? await readDailySalesForOwner({ role: user.role, month: opsMonth }) : null;
  const ops = opsAssessment(opsDaily && opsDaily.ok ? peopleFromDaily(opsDaily.detail) : []);
  const opsCompany = rows.find((row) => row.month === opsMonth);
  const yuan = (value: number | null | undefined) => {
    const text = money2(value);
    return text === "—" ? "—" : `${text} 元`;
  };
  const poster = posterLines({
    month: opsMonth,
    orders: int(opsCompany?.orders),
    profit: yuan(opsCompany?.profit),
    door: int(opsCompany?.door_orders),
    stores: compareStores.map((store) => {
      const hit = storeMetrics.rows.find((row) => row.scope === store.id && row.month === opsMonth);
      return { name: store.name, profit: yuan(hit?.profit) };
    }),
  });
  const reviewRows = buildTargetReviewRows({ months: rows, targets: siteTargets, companyNetProfit: companyNetMap });
  const fmtReview = (metric: SiteTargetMetric, v: number | null) =>
    v === null ? "—" : metric === "orders" ? int(v) : `${money2(v)} 元`;

  return (
    <>
        <h2 className="section-title">按月汇总（公司合计，{metricSpan}）</h2>
        <div className="card table-wrap">
          <table className="report">
            <thead>
              <tr>
                <th>月份</th>
                <th>单量</th>
                <th>分润（元）</th>
                <th>上门单量</th>
                {sensitive ? (
                  <>
                    <th>工资成本（元）</th>
                    <th>工资占分润比</th>
                    <th>人均分润（元）</th>
                    <th>净利暂定（元）</th>
                    <th>当月报销花费（元）</th>
                    <th>公司口径净利（元）</th>
                    <th>利润率（分润）</th>
                    {showRevenueMargin ? <th>利润率（营收）</th> : null}
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month}>
                  <td>{r.month}</td>
                  <td>{int(r.orders)}</td>
                  <td>{money2(r.profit)}</td>
                  <td>{int(r.door_orders)}</td>
                  {sensitive ? (
                    <>
                      <td>{money2(r.wage_cost)}</td>
                      <td>{pct(r.wage_ratio)}</td>
                      <td>{money2(r.per_capita_profit)}</td>
                      <td>{money2(r.net_profit_provisional)}</td>
                      <td>{money2(operatingByMonth.get(r.month)?.expenseTotal)}</td>
                      <td>{operatingByMonth.get(r.month)?.companyNetProfit == null ? "—" : money2(operatingByMonth.get(r.month)?.companyNetProfit)}</td>
                      <td>{operatingByMonth.get(r.month)?.profitMargin == null ? "—" : pct(operatingByMonth.get(r.month)?.profitMargin)}</td>
                      {showRevenueMargin ? <td>{operatingByMonth.get(r.month)?.revenueMargin == null ? "—" : pct(operatingByMonth.get(r.month)?.revenueMargin)}</td> : null}
                    </>
                  ) : null}
                </tr>
              ))}
              <tr className="total">
                <td>合计</td>
                <td>{int(tOrders)}</td>
                <td>{money2(tProfit)}</td>
                <td>{int(tDoor)}</td>
                {sensitive ? (
                  <>
                    <td>{money2(tWage)}</td>
                    <td>—</td>
                    <td>—</td>
                    <td>—</td>
                    <td>{money2(totalExpense)}</td>
                    <td>—</td>
                    <td>—</td>
                    {showRevenueMargin ? <td>—</td> : null}
                  </>
                ) : null}
              </tr>
            </tbody>
          </table>
        </div>
        {storeMetrics.unavailable ? <p className="page-desc">门店月度数据暂时读不到。</p> : null}

        {sensitive ? (
          <>
            <h2 className="section-title">目标达成复盘</h2>
            <div className="card table-wrap">
              <table className="report">
                <thead>
                  <tr>
                    <th>月份</th>
                    <th style={{ textAlign: "left" }}>口径</th>
                    <th>目标</th>
                    <th>实际</th>
                    <th>达成率</th>
                    <th style={{ textAlign: "left" }}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewRows.map((x) => (
                    <tr key={`${x.month}-${x.metric}`}>
                      <td>{x.month}</td>
                      <td style={{ textAlign: "left" }}>{TARGET_METRIC_LABEL[x.metric]}</td>
                      <td>{x.targetValue === null ? "—" : fmtReview(x.metric, x.targetValue)}</td>
                      <td>{fmtReview(x.metric, x.actual)}</td>
                      <td>{x.rate === null ? "—" : `${x.rate.toFixed(1)}%`}</td>
                      <td style={{ textAlign: "left" }}>{x.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h2 className="section-title">全站月目标</h2>
            <MonthlyTargetCard
              initialTargets={siteTargets}
              actuals={rows.map((row) => ({
                month: row.month,
                profit: row.profit ?? null,
                orders: row.orders ?? null,
                net: operatingByMonth.get(row.month)?.companyNetProfit ?? null,
              }))}
              role={user.role}
              demo={user.demo}
              userId={user.id}
            />
            <TargetReviewExport rows={reviewRows} />
          </>
        ) : null}

        {compareYearsInData.length > 1 ? (
          <div className="compare-filter" role="navigation" aria-label="年份">
            <span className="compare-filter-label">年份</span>
            {compareYearsInData.map((year) => (
              <Link
                key={year}
                href={focusMonth && focusMonth.startsWith(year) ? `/business/aihuishou/reports?month=${focusMonth}` : `/business/aihuishou/reports?year=${year}`}
                className={`chip${year === selectedYear ? " chip-active" : ""}`}
                aria-current={year === selectedYear ? "page" : undefined}
              >
                {year}
              </Link>
            ))}
          </div>
        ) : null}
        <h2 className="section-title">多店对比</h2>
        <div className="card table-wrap">
          <table className="report">
            <thead>
              <tr>
                <th rowSpan={2}>月份</th>
                {compareBoards.map((board) => (
                  <th key={board.store.id} colSpan={sensitive ? 4 : 1}>
                    {board.store.name}
                  </th>
                ))}
              </tr>
              <tr>
                {compareBoards.map((board) => (
                  <ReportStoreHead key={board.store.id} sensitive={sensitive} />
                ))}
              </tr>
            </thead>
            <tbody>
              {compareMonths.map((month) => (
                <tr key={month} id={`m-${month}`} className={month === focusMonth ? "row-selected" : undefined}>
                  <td>{month}</td>
                  {compareBoards.map((board) => (
                    <ReportStoreCells
                      key={board.store.id}
                      cell={board.cells.find((item) => item.month === month)}
                      sensitive={sensitive}
                      unavailable={compareUnavailable}
                    />
                  ))}
                </tr>
              ))}
              <tr className="total">
                <td>合计</td>
                {compareBoards.map((board) => (
                  <ReportTotalCells
                    key={board.store.id}
                    salesTotal={sumCompareSales(board.cells.map((cell) => cell.sales))}
                    costTotal={sumCompareCosts(board.cells)}
                    sensitive={sensitive}
                  />
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        {sensitive && sepNetAdjusted !== null ? (
          <>
            <h2 className="section-title">最新完整口径汇总（{completeMonth}）</h2>
            <section className="net-summary-card" aria-label={`${completeMonth} 扣门店成本后净利汇总`}>
              <div>
                <div className="net-panel-label">扣门店成本后净利</div>
                <KpiValue
                  value={money(sepNetAdjusted)}
                  unit="元"
                  tone={sepNetAdjusted < 0 ? "negative" : "positive"}
                />
                <div className="kpi-sub">公司合计 · 与爱回收仪表盘同一口径</div>
              </div>
              <div className="net-panel-breakdown">
                <div className="net-line">
                  <span>扣成本前净利暂定</span>
                  <strong>{money2(sepNetBase)} 元</strong>
                </div>
                <div className="net-line">
                  <span>工资分摊与已知扣款</span>
                  <strong>已含在扣成本前净利中</strong>
                </div>
                <div className="net-line">
                  <span>门店成本（{sepCostDesc?.items ?? "—"}）</span>
                  <strong className="negative-text">−{money2(sepCostTotal)} 元</strong>
                </div>
                <div className="net-line">
                  <span>公司花费（报销）当月（未报销 {money2(sepOp?.expenseUnreimbursed)} 元）</span>
                  <strong className="negative-text">−{money2(sepOp?.expenseTotal)} 元</strong>
                </div>
                <div className="net-line">
                  <span>公司口径净利</span>
                  <strong>{money2(sepOp?.companyNetProfit)} 元</strong>
                </div>
                <div className="net-line">
                  <span>利润率（分润）（净利润 ÷ 当月分润）</span>
                  <strong>{sepOp?.profitMargin == null ? "—" : pct(sepOp?.profitMargin)}</strong>
                </div>
              </div>
            </section>

            <h2 className="section-title">年回报率结论（{operating.annual.label}）</h2>
            <div className="card">
              <p style={{ marginTop: 0 }}>
                <strong>年回报率：{operating.annual.returnRate === null ? "—" : pct(operating.annual.returnRate)}</strong>
              </p>
              <p>近12个月 {operating.rolling12.returnRate === null ? "—" : pct(operating.rolling12.returnRate)}</p>
              <details>
                <summary>计算明细</summary>
                <p>
                  年度净利润 {money2(operating.annual.annualNetProfit)} 元，投入 {money2(operating.annual.investedCost)} 元
                  （门店成本 {money2(operating.annual.storeCostsTotal)} 元，报销 {money2(operating.annual.expenseAllTotal)} 元，工资 {money2(operating.annual.wageTotal)} 元）。
                  覆盖 {operating.annual.coverageMonths.join("、") || "—"}。投入月份 {coverageRange(operating.annual.investedCoverageMonths)}。
                </p>
                <p>
                  近12个月净利润 {money2(operating.rolling12.annualNetProfit)} 元，投入 {money2(operating.rolling12.investedCost)} 元。
                  覆盖 {operating.rolling12.coverageMonths.join("、") || "—"}。投入月份 {coverageRange(operating.rolling12.investedCoverageMonths)}。
                </p>
              </details>
            </div>
          </>
        ) : null}

        <h2 className="section-title">转发长图（{opsMonth}）</h2>
        <div className="card">
          <ReportPosterButton month={opsMonth} lines={poster} />
        </div>
        {sensitive ? <OpsAssessment month={opsMonth} rows={ops.rows} missing={ops.missing} /> : null}

        <h2 className="section-title">门店汇总（到店口径，{metricSpan}）</h2>
        <div className="card table-wrap">
          <table className="report">
            <thead>
              <tr>
                <th>门店</th>
                <th>到店分润合计（元）</th>
                <th>{completeMonth ?? "完整口径"} 到店分润（元）</th>
                {sensitive ? <th>{completeMonth ?? "完整口径"} 净利暂定（元）</th> : null}
              </tr>
            </thead>
            <tbody>
              {compareStores.map((store) => {
                const storeRows = storeMetrics.rows.filter((row) => row.scope === store.id);
                const total = storeRows.reduce((sum, row) => sum + (row.profit ?? 0), 0);
                const latestRow = completeMonth ? storeRows.find((row) => row.month === completeMonth) : undefined;
                return (
                  <tr key={store.id}>
                    <td>{store.name}</td>
                    <td>{money2(total)}</td>
                    <td>{money2(latestRow?.profit)}</td>
                    {sensitive ? <td>{money2(latestRow?.net_profit_provisional)}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
    </>
  );
}

function ReportStoreHead({ sensitive }: { sensitive: boolean }) {
  return (
    <>
      <th>分润 / 回收（元）</th>
      {sensitive ? (
        <>
          <th>门店成本（元）</th>
          <th>净利暂定·扣成本后（元）</th>
          <th>利润率（分润）</th>
        </>
      ) : null}
    </>
  );
}

function ReportStoreCells({
  cell,
  sensitive,
  unavailable,
}: {
  cell: CompareCell | undefined;
  sensitive: boolean;
  unavailable: string;
}) {
  const sales = cell ? formatCompareSales(cell.sales, "table", unavailable).text : "—";
  return (
    <>
      <td><Faint text={sales} /></td>
      {sensitive ? (
        <>
          <td><Faint text={cell?.storeCosts == null ? "—" : money2(cell.storeCosts)} /></td>
          <td><Faint text={cell?.netAfterCosts == null ? "—" : money2(cell.netAfterCosts)} /></td>
          <td><Faint text={cell?.profitMargin == null ? "—" : pct(cell.profitMargin)} /></td>
        </>
      ) : null}
    </>
  );
}

function Faint({ text }: { text: string }) {
  const faint = text === "—" || text === "暂无";
  return <span className={faint ? "compare-faint" : undefined}>{text}</span>;
}

function ReportTotalCells({
  salesTotal,
  costTotal,
  sensitive,
}: {
  salesTotal: { profit: number | null; recycle: number | null };
  costTotal: number;
  sensitive: boolean;
}) {
  const lines = [
    salesTotal.profit != null ? `分润 ${money2(salesTotal.profit)}` : null,
    salesTotal.recycle != null ? `回收 ${money2(salesTotal.recycle)}` : null,
  ].filter((line): line is string => line != null);
  return (
    <>
      <td>{lines.length === 0 ? <Faint text="—" /> : lines.map((line) => <span key={line} className="compare-total-split">{line}</span>)}</td>
      {sensitive ? (
        <>
          <td>{money2(costTotal)}</td>
          <td><Faint text="—" /></td>
          <td><Faint text="—" /></td>
        </>
      ) : null}
    </>
  );
}
