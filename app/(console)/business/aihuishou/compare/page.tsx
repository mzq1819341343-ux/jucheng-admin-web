import Link from "next/link";
import { getCurrentUser, getMetrics, canSeeSensitive, getStoreCosts, getStores, realMode } from "@/lib/data";
import {
  assembleStoreYear,
  compareSalesLabel,
  compareYears,
  dailyMonthHasSales,
  formatCompareSales,
  monthsNeedingDailyRead,
  monthsOfYear,
  selectCompareMonth,
  sumCompareCosts,
  sumCompareSales,
  type CompareCell,
  type DailyMonthRead,
} from "@/lib/compare-months";
import { readDailySalesForOwner } from "@/lib/daily-person-store-sales";
import type { StoreOption } from "@/lib/monthly-sales-targets";
import { STORE_LABEL, type StoreScope } from "@/lib/stores";
import { money2, pct } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * 两店对比：先选年，再选该年的月份。
 * 2026-01 至 2026-09 仍走月度分润（lib/compare-months → buildStoreComparison）。
 * 没有月度分润的月份，老板按经营概览同一套按日门店回收合计；没有非零回收显示「暂无」。
 * 净利暂定与利润率仍只在月度口径完整的月份出数（当前仅 2026-09）。
 */

function unavailableText(user: { demo: boolean; role: string }): string {
  if (user.demo) return "没有按日实绩";
  if (user.role !== "owner") return "仅老板可看";
  return "暂时读不到";
}

function StoreCard({
  scope,
  cell,
  sensitive,
  unavailable,
}: {
  scope: StoreScope;
  cell: CompareCell | undefined;
  sensitive: boolean;
  unavailable: string;
}) {
  const sales = cell
    ? formatCompareSales(cell.sales, "card", unavailable)
    : { text: "—", numeric: false };
  const label = cell ? compareSalesLabel(cell.sales) : "当月分润";
  const net = cell?.netAfterCosts ?? null;
  return (
    <section className="card compare-card" aria-label={`${STORE_LABEL[scope]} ${cell?.month ?? ""} 对比`}>
      <div className="compare-store">{STORE_LABEL[scope]}</div>
      <div className="compare-main">
        <span>{label}</span>
        <strong className={sales.numeric ? undefined : "compare-note-value"}>
          {sales.text}
          {sales.numeric ? <span className="compare-unit"> 元</span> : null}
        </strong>
      </div>
      {sensitive ? (
        <div className="net-panel-breakdown">
          <div className="net-line">
            <span>门店成本</span>
            <strong>{cell?.storeCosts == null ? "—" : `${money2(cell.storeCosts)} 元`}</strong>
          </div>
          <div className="net-line">
            <span>扣成本后净利暂定</span>
            <strong className={net !== null && net < 0 ? "negative-text" : undefined}>
              {net === null ? "—" : `${money2(net)} 元`}
            </strong>
          </div>
          <div className="net-line">
            <span>利润率（分润）</span>
            <strong>{cell?.profitMargin == null ? "—" : pct(cell.profitMargin)}</strong>
          </div>
          <div className="net-line">
            <span>利润率（营收）</span>
            <strong>—</strong>
          </div>
        </div>
      ) : (
        <div className="net-panel-breakdown">
          <div className="net-line">
            <span>营收</span>
            <strong>—</strong>
          </div>
        </div>
      )}
    </section>
  );
}

function SalesCell({ cell, unavailable }: { cell: CompareCell | undefined; unavailable: string }) {
  if (!cell) return "—";
  return formatCompareSales(cell.sales, "table", unavailable).text;
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await getCurrentUser();
  const sensitive = canSeeSensitive(user.role);
  const realOwner = user.role === "owner" && realMode(user);
  const [wanda, friendship, costs, dbStores] = await Promise.all([
    getMetrics("wanda", user.role),
    getMetrics("friendship", user.role),
    sensitive ? getStoreCosts(user) : Promise.resolve([]),
    realOwner ? getStores(user) : Promise.resolve([] as StoreOption[]),
  ]);

  const metricMonths = [...new Set([...wanda.rows, ...friendship.rows].map((row) => row.month))].sort();
  const gaps = monthsNeedingDailyRead(metricMonths);
  const storeName: Record<StoreScope, string> = {
    wanda: dbStores.find((store) => store.id === "wanda")?.name || STORE_LABEL.wanda,
    friendship: dbStores.find((store) => store.id === "friendship")?.name || STORE_LABEL.friendship,
  };
  const dailyEntries = await Promise.all(
    gaps.map(async (month) => {
      if (!realOwner) return [month, { status: "skipped" } as const] as const;
      const result = await readDailySalesForOwner({ role: user.role, month });
      if (!result.ok) return [month, { status: "unavailable" } as const] as const;
      return [month, { status: "ok", detail: result.detail } as const] as const;
    }),
  );
  const daily: Record<string, DailyMonthRead> = Object.fromEntries(dailyEntries);
  const names = [storeName.wanda, storeName.friendship];
  const dailySalesMonths = gaps.filter((month) => dailyMonthHasSales(daily[month], names));
  const params = await searchParams;
  const selected = selectCompareMonth({
    metricMonths,
    dailySalesMonths,
    monthParam: params.month ?? null,
    yearParam: params.year ?? null,
  });
  const unavailable = unavailableText(user);
  const years = compareYears(metricMonths);
  const yearMonths = selected ? monthsOfYear(selected.year) : [];
  const friendshipCells = selected
    ? assembleStoreYear({
        scope: "friendship",
        storeName: storeName.friendship,
        metrics: friendship.rows,
        storeCosts: costs,
        year: selected.year,
        daily,
      })
    : [];
  const wandaCells = selected
    ? assembleStoreYear({
        scope: "wanda",
        storeName: storeName.wanda,
        metrics: wanda.rows,
        storeCosts: costs,
        year: selected.year,
        daily,
      })
    : [];
  const friendshipByMonth = new Map(friendshipCells.map((cell) => [cell.month, cell]));
  const wandaByMonth = new Map(wandaCells.map((cell) => [cell.month, cell]));
  const selF = selected ? friendshipByMonth.get(selected.month) : undefined;
  const selW = selected ? wandaByMonth.get(selected.month) : undefined;
  const friendshipSalesTotal = sumCompareSales(friendshipCells.map((cell) => cell.sales));
  const wandaSalesTotal = sumCompareSales(wandaCells.map((cell) => cell.sales));
  const friendshipCostTotal = sumCompareCosts(friendshipCells);
  const wandaCostTotal = sumCompareCosts(wandaCells);
  const colsPerStore = sensitive ? 5 : 2;

  return (
    <>
      <main className="container compare-page">
        <div className="eyebrow">
          <span className="en">AIHUISHOU · COMPARE</span>
          <span className="eyebrow-cn">业务板块 · 爱回收</span>
        </div>
        <h1 className="page-title">两店对比</h1>
        <p className="page-desc">
          友谊 vs 万达同月并排。2026-01 至 2026-09 仍是到店分润，与报表页同一核算来源。没有月度分润的月份，销售用经营概览同一套门店回收按日合计；没有销售数时显示「暂无」，不把 0 当成业绩。营收口径待接入（订单金额数据缺失），利润率（营收）整列「—」，不以分润冒充。
        </p>

        {selected ? (
          <div className="compare-filters">
            <div className="compare-filter" role="navigation" aria-label="年份">
              <span className="compare-filter-label">年份</span>
              {years.map((year) => (
                <Link
                  key={year}
                  href={
                    year === selected.year
                      ? `/business/aihuishou/compare?month=${selected.month}`
                      : `/business/aihuishou/compare?year=${year}`
                  }
                  className={`chip${year === selected.year ? " chip-active" : ""}`}
                  aria-current={year === selected.year ? "page" : undefined}
                >
                  {year}
                </Link>
              ))}
            </div>
            <div className="compare-filter" role="navigation" aria-label="月份">
              <span className="compare-filter-label">月份</span>
              {yearMonths.map((month) => (
                <Link
                  key={month}
                  href={`/business/aihuishou/compare?month=${month}`}
                  className={`chip${month === selected.month ? " chip-active" : ""}`}
                  aria-current={month === selected.month ? "page" : undefined}
                >
                  {month}
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <p className="page-desc">没有可对比的经营月份。</p>
        )}

        {selected ? (
          <>
            <h2 className="section-title" style={{ marginTop: 8 }}>
              {selected.month} 单月对比
            </h2>
            <div className="compare-grid">
              <StoreCard scope="friendship" cell={selF} sensitive={sensitive} unavailable={unavailable} />
              <StoreCard scope="wanda" cell={selW} sensitive={sensitive} unavailable={unavailable} />
            </div>
            {sensitive && selW?.netAfterCosts == null && selF?.netAfterCosts == null ? (
              <p className="page-desc" style={{ marginTop: 12 }}>
                {selected.month} 尚无完整净利口径：净利暂定与利润率显示「—」，待该月工资分摊与已知扣款补齐后出数，不估算（当前仅 2026-09 完整）。
              </p>
            ) : null}

            <h2 className="section-title">逐月对比（到店口径）</h2>
            <div className="card table-wrap">
              <table className="report">
                <thead>
                  <tr>
                    <th rowSpan={2}>月份</th>
                    <th colSpan={colsPerStore}>石河子友谊商厦店</th>
                    <th colSpan={colsPerStore}>石河子万达店</th>
                  </tr>
                  <tr>
                    <th>分润（元）</th>
                    {sensitive ? (
                      <>
                        <th>门店成本（元）</th>
                        <th>净利暂定·扣成本后（元）</th>
                        <th>利润率（分润）</th>
                        <th>
                          利润率（营收）
                          <span className="th-note">营收待接入</span>
                        </th>
                      </>
                    ) : (
                      <th>营收（元）</th>
                    )}
                    <th>分润（元）</th>
                    {sensitive ? (
                      <>
                        <th>门店成本（元）</th>
                        <th>净利暂定·扣成本后（元）</th>
                        <th>利润率（分润）</th>
                        <th>
                          利润率（营收）
                          <span className="th-note">营收待接入</span>
                        </th>
                      </>
                    ) : (
                      <th>营收（元）</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {yearMonths.map((month) => {
                    const friendshipCell = friendshipByMonth.get(month);
                    const wandaCell = wandaByMonth.get(month);
                    return (
                      <tr key={month} className={month === selected.month ? "row-selected" : undefined}>
                        <td>{month}</td>
                        <td>
                          <SalesCell cell={friendshipCell} unavailable={unavailable} />
                        </td>
                        {sensitive ? (
                          <>
                            <td>{friendshipCell?.storeCosts == null ? "—" : money2(friendshipCell.storeCosts)}</td>
                            <td>{friendshipCell?.netAfterCosts == null ? "—" : money2(friendshipCell.netAfterCosts)}</td>
                            <td>{friendshipCell?.profitMargin == null ? "—" : pct(friendshipCell.profitMargin)}</td>
                            <td>—</td>
                          </>
                        ) : (
                          <td>—</td>
                        )}
                        <td>
                          <SalesCell cell={wandaCell} unavailable={unavailable} />
                        </td>
                        {sensitive ? (
                          <>
                            <td>{wandaCell?.storeCosts == null ? "—" : money2(wandaCell.storeCosts)}</td>
                            <td>{wandaCell?.netAfterCosts == null ? "—" : money2(wandaCell.netAfterCosts)}</td>
                            <td>{wandaCell?.profitMargin == null ? "—" : pct(wandaCell.profitMargin)}</td>
                            <td>—</td>
                          </>
                        ) : (
                          <td>—</td>
                        )}
                      </tr>
                    );
                  })}
                  <tr className="total">
                    <td>合计</td>
                    <td>{friendshipSalesTotal == null ? "—" : money2(friendshipSalesTotal)}</td>
                    {sensitive ? (
                      <>
                        <td>{money2(friendshipCostTotal)}</td>
                        <td>—</td>
                        <td>—</td>
                        <td>—</td>
                      </>
                    ) : (
                      <td>—</td>
                    )}
                    <td>{wandaSalesTotal == null ? "—" : money2(wandaSalesTotal)}</td>
                    {sensitive ? (
                      <>
                        <td>{money2(wandaCostTotal)}</td>
                        <td>—</td>
                        <td>—</td>
                        <td>—</td>
                      </>
                    ) : (
                      <td>—</td>
                    )}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="page-desc" style={{ marginTop: 12 }}>
              {sensitive
                ? "单店净利暂定 = 该店净利暂定（到店口径，已扣该店工资分摊与已知扣款）− 该店当月门店成本；仅 2026-09 有完整口径，其余月份显示「—」不估算。"
                : ""}
              报销为公司级花费，不摊入单店对比（公司口径见报表页与总览）。上门单只看两店合计，不计入单店业绩。
              友谊店 2026-02 开业，2026-01 无经营数据。
              2026-11 与 2026-12 的销售数是门店回收按日合计（与经营概览同一读法，只加门店回收，不含网单，不含石河子-聚成云上门组）。没有这家店的非零门店回收时显示「暂无」，不把 0 当成业绩，销售合计也不把这个月记成 0。
            </p>
          </>
        ) : null}
      </main>
    </>
  );
}
