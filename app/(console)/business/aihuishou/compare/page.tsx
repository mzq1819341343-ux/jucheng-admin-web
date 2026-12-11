import Link from "next/link";
import { getCurrentUser, getStoreMetrics, canSeeSensitive, getStoreCosts, getStores, realMode } from "@/lib/data";
import {
  assembleStoreYear,
  compareSalesLabel,
  compareUnavailableText,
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
  type CompareCell,
} from "@/lib/compare-months";
import { dailyNamesFromReads, loadGapDaily } from "@/lib/compare-load";
import { readDailyYearsForOwner } from "@/lib/daily-person-store-sales";
import { STORE_LABEL } from "@/lib/stores";
import { listOperatingStores, type NamedStore } from "@/lib/store-catalog";
import { money2, pct } from "@/lib/format";
import { shanghaiYearMonth } from "@/lib/salary-realtime";

export const dynamic = "force-dynamic";

/**
 * 多店对比：先选年，再选该年的月份。有数据的店并排。
 * 有月度分润的月份走到店分润。没有月度分润的月份，老板按经营概览同一套按日门店回收合计。
 * 上门组不是门店。净利暂定与利润率只在月度口径完整的月份出数。
 */

const FALLBACK_ROSTER: NamedStore[] = [
  { id: "friendship", name: STORE_LABEL.friendship },
  { id: "wanda", name: STORE_LABEL.wanda },
];

function StoreCard({
  store,
  cell,
  sensitive,
  unavailable,
}: {
  store: NamedStore;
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
    <section className="card compare-card" aria-label={`${store.name} ${cell?.month ?? ""} 对比`}>
      <div className="compare-store">{store.name}</div>
      <div className="compare-main">
        <span className="compare-main-label">{label}</span>
        <strong className={sales.numeric ? undefined : "compare-note-value"}>
          {sales.text}
          {sales.numeric ? <span className="compare-unit">元</span> : null}
        </strong>
      </div>
      {sensitive ? (
        <div className="net-panel-breakdown">
          <DetailLine label="门店成本" text={cell?.storeCosts == null ? "—" : `${money2(cell.storeCosts)} 元`} />
          <DetailLine
            label="扣成本后净利暂定"
            text={net === null ? "—" : `${money2(net)} 元`}
            negative={net !== null && net < 0}
          />
          <DetailLine label="利润率（分润）" text={cell?.profitMargin == null ? "—" : pct(cell.profitMargin)} />
          <DetailLine label="利润率（营收）" text="—" />
        </div>
      ) : (
        <div className="net-panel-breakdown">
          <DetailLine label="营收" text="—" />
        </div>
      )}
    </section>
  );
}

function DetailLine({ label, text, negative }: { label: string; text: string; negative?: boolean }) {
  const faint = text === "—" || text === "暂无";
  return (
    <div className={`net-line${faint ? " is-faint" : ""}`}>
      <span>{label}</span>
      <strong className={negative ? "negative-text" : undefined}>{text}</strong>
    </div>
  );
}

function CellText({ text }: { text: string }) {
  const faint = text === "—" || text === "暂无";
  return <span className={faint ? "compare-faint" : undefined}>{text}</span>;
}

function SalesCell({ cell, unavailable }: { cell: CompareCell | undefined; unavailable: string }) {
  if (!cell) return <CellText text="—" />;
  return <CellText text={formatCompareSales(cell.sales, "table", unavailable).text} />;
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await getCurrentUser();
  const sensitive = canSeeSensitive(user.role);
  const realOwner = user.role === "owner" && realMode(user);
  const [storeMetrics, costs, dbStores] = await Promise.all([
    getStoreMetrics(user.role),
    sensitive ? getStoreCosts(user) : Promise.resolve([]),
    getStores(user),
  ]);

  const metricMonths = [...new Set(storeMetrics.rows.map((row) => row.month))].sort();
  const calendarYear = shanghaiYearMonth().slice(0, 4);
  const costMonths = costs.map((cost) => cost.month);
  const dailyYearRead = realOwner ? await readDailyYearsForOwner({ role: user.role }) : null;
  const dailyYears = dailyYearRead && dailyYearRead.ok ? dailyYearRead.years : [];
  const gaps = monthsNeedingDailyRead(
    metricMonths,
    compareYears({ metricMonths, dailyMonths: dailyYears, costMonths, calendarYear }),
  );
  const daily = await loadGapDaily({ role: realOwner ? user.role : null, months: gaps });
  const roster = dbStores.length > 0 ? dbStores : FALLBACK_ROSTER;
  const stores = listOperatingStores({
    roster,
    metricScopes: storeMetrics.rows.map((row) => row.scope),
    dailyNames: dailyNamesFromReads(daily),
    costScopes: costs.map((cost) => cost.scope),
    pinFirst: ["friendship", "wanda"],
  });
  const names = stores.map((store) => store.name);
  const dailySalesMonths = gaps.filter((month) => dailyMonthHasSales(daily[month], names));
  const params = await searchParams;
  const selected = selectCompareMonth({
    metricMonths,
    dailySalesMonths,
    costMonths,
    calendarYear,
    monthParam: params.month ?? null,
    yearParam: params.year ?? null,
  });
  const unavailable = compareUnavailableText(user);
  const years = compareYears({
    metricMonths,
    dailyMonths: [...dailyYears, ...dailySalesMonths],
    costMonths,
    calendarYear,
  });
  const completeMonths = [
    ...new Set(
      storeMetrics.rows
        .filter((row) => typeof row.net_profit_provisional === "number")
        .map((row) => row.month),
    ),
  ].sort();
  const metricSpan = formatMonthSpan(metricMonths);
  const dailyPhrase = formatDailyMonthPhrase(dailySalesMonths);
  const completePhrase = formatCompletePhrase(completeMonths);
  const yearMonths = selected ? monthsOfYear(selected.year) : [];
  const boards = selected
    ? stores.map((store) => ({
        store,
        cells: assembleStoreYear({
          scope: store.id,
          storeName: store.name,
          metrics: storeMetrics.rows.filter((row) => row.scope === store.id),
          storeCosts: costs,
          year: selected.year,
          daily,
        }),
      }))
    : [];
  const byStore = new Map(boards.map((board) => [board.store.id, new Map(board.cells.map((cell) => [cell.month, cell]))]));
  const selectedCells = boards.map((board) => ({
    store: board.store,
    cell: selected ? byStore.get(board.store.id)?.get(selected.month) : undefined,
  }));
  const colsPerStore = sensitive ? 5 : 2;

  return (
    <>
      <main className="container compare-page">
        <h1 className="page-title">多店对比</h1>
        <p className="page-desc">
          有数据的门店并排。
          {metricSpan === "暂无" ? "还没有月度分润。" : `${metricSpan} 是到店分润。`}
          {dailyPhrase ? `${dailyPhrase}是门店回收按日合计，不含上门组。` : "没有月度分润的月份按门店回收合计，不含上门组。"}
          没有数显示「暂无」，不把 0 当成业绩。营收利润率待接入。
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
            <div className="compare-filter compare-month-filter" role="navigation" aria-label="月份">
              <span className="compare-filter-label">月份</span>
              <div className="compare-month-chips">
                <div className="compare-month-grid">
                  {yearMonths.map((month) => (
                    <Link
                      key={month}
                      href={`/business/aihuishou/compare?month=${month}`}
                      className={`chip${month === selected.month ? " chip-active" : ""}`}
                      aria-current={month === selected.month ? "page" : undefined}
                      aria-label={month}
                    >
                      {Number(month.slice(5))}月
                    </Link>
                  ))}
                </div>
              </div>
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
              {selectedCells.map(({ store, cell }) => (
                <StoreCard key={store.id} store={store} cell={cell} sensitive={sensitive} unavailable={unavailable} />
              ))}
            </div>
            {sensitive && selectedCells.every(({ cell }) => cell?.netAfterCosts == null) ? (
              <p className="page-desc" style={{ marginTop: 12 }}>
                本月净利和利润率显示「—」，不估算。{completePhrase}。
              </p>
            ) : null}

            <h2 className="section-title">逐月对比（到店口径）</h2>
            <div className="card table-wrap compare-scroll">
              <table className="report">
                <thead>
                  <tr>
                    <th rowSpan={2}>月份</th>
                    {boards.map((board) => (
                      <th key={board.store.id} colSpan={colsPerStore}>
                        {board.store.name}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {boards.map((board) => (
                      <StoreHead key={board.store.id} sensitive={sensitive} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {yearMonths.map((month) => (
                    <tr key={month} className={month === selected.month ? "row-selected" : undefined}>
                      <td>{month}</td>
                      {boards.map((board) => (
                        <StoreCells
                          key={board.store.id}
                          cell={byStore.get(board.store.id)?.get(month)}
                          sensitive={sensitive}
                          unavailable={unavailable}
                        />
                      ))}
                    </tr>
                  ))}
                  <tr className="total">
                    <td>合计</td>
                    {boards.map((board) => {
                      const salesTotal = sumCompareSales(board.cells.map((cell) => cell.sales));
                      const costTotal = sumCompareCosts(board.cells);
                      return (
                        <TotalCells key={board.store.id} salesTotal={salesTotal} costTotal={costTotal} sensitive={sensitive} />
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="page-desc" style={{ marginTop: 12 }}>
              {sensitive ? `${completePhrase}。` : ""}
              {dailyPhrase ? `${dailyPhrase}是门店回收按日合计，不含上门组；` : "没有月度分润的月份是门店回收按日合计，不含上门组；"}
              没有数显示「暂无」，合计不记成 0。报销不摊入单店。
            </p>
          </>
        ) : null}
      </main>
    </>
  );
}

function StoreHead({ sensitive }: { sensitive: boolean }) {
  return (
    <>
      <th>分润（元）</th>
      {sensitive ? (
        <>
          <th>门店成本（元）</th>
          <th>净利暂定·扣成本后（元）</th>
          <th>利润率（分润）</th>
          <th>利润率（营收）</th>
        </>
      ) : (
        <th>营收（元）</th>
      )}
    </>
  );
}

function StoreCells({
  cell,
  sensitive,
  unavailable,
}: {
  cell: CompareCell | undefined;
  sensitive: boolean;
  unavailable: string;
}) {
  return (
    <>
      <td>
        <SalesCell cell={cell} unavailable={unavailable} />
      </td>
      {sensitive ? (
        <>
          <td><CellText text={cell?.storeCosts == null ? "—" : money2(cell.storeCosts)} /></td>
          <td><CellText text={cell?.netAfterCosts == null ? "—" : money2(cell.netAfterCosts)} /></td>
          <td><CellText text={cell?.profitMargin == null ? "—" : pct(cell.profitMargin)} /></td>
          <td><CellText text="—" /></td>
        </>
      ) : (
        <td><CellText text="—" /></td>
      )}
    </>
  );
}

function TotalCells({
  salesTotal,
  costTotal,
  sensitive,
}: {
  salesTotal: number | null;
  costTotal: number;
  sensitive: boolean;
}) {
  return (
    <>
      <td><CellText text={salesTotal == null ? "—" : money2(salesTotal)} /></td>
      {sensitive ? (
        <>
          <td>{money2(costTotal)}</td>
          <td><CellText text="—" /></td>
          <td><CellText text="—" /></td>
          <td><CellText text="—" /></td>
        </>
      ) : (
        <td><CellText text="—" /></td>
      )}
    </>
  );
}
