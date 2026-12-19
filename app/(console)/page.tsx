import { Detail, Period, Trend, PayrollSummary } from "@/components/OverviewTools";
import Glyph from "@/components/Glyph";
import { Suspense } from "react";
import Link from "next/link";
import { SectionSkeleton } from "@/components/PageSkeleton";
import DailySalesChart from "@/components/DailySalesChart";
import PersonStoreTargetForm from "@/components/PersonStoreTargetForm";
import {
  getCurrentUser,
  getMyBusinesses,
  getMetrics,
  getStoreMetrics,
  canAccessBusiness,
  canSeeSensitive,
  getStoreCosts,
  getExpenseClaims,
  getStores,
  getMonthlySalesTargets,
  getEmployees,
  realMode,
  type StoreCost,
  type ExpenseClaim,
  type MetricRow,
} from "@/lib/data";
import { isOverdueUnreimbursed } from "@/lib/expenses";
import {
  groupMoney,
  presentDailySales,
  readDailySalesForOwner,
  readDailyYearsForOwner,
  readLatestDailyWrite,
  trendSeries,
  type RankRow,
} from "@/lib/daily-person-store-sales";
import { money, money2, int } from "@/lib/format";
import {
  TARGET_READ_UNAVAILABLE,
  TARGET_TABLE_MISSING_READ,
  recycleAchievement,
  type MonthlySalesTargetRead,
  type StoreOption,
} from "@/lib/monthly-sales-targets";
import { readSalaryActor } from "@/lib/salary-actor";
import { loadMistakeTotals } from "@/lib/salary-mistake-query";
import {
  buildRealtimeSalary,
  isMissingHandFillColumn,
  realtimeReadDecision,
  type RealtimeSalaryResponse,
  type SalaryRealtimeDraftRow,
  shanghaiYearMonth,
} from "@/lib/salary-realtime";
import { STORE_LABEL } from "@/lib/stores";
import { compareYears, monthsOfYear } from "@/lib/calendar-years";
import { listOperatingStores } from "@/lib/store-catalog";

export const dynamic = "force-dynamic";

function DeniedNotice() {
  return (
    <div className="notice">
      你未被授权进入该业务板块（或该板块尚未开放），入口未对你开放。如需开通，请联系老板在「成员与权限」页为你勾选对应业务。
    </div>
  );
}

function shiftMonth(ym: string, delta: number) {
  const [year, month] = ym.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(ym: string) {
  const [year, month] = ym.split("-");
  return `${year}年${Number(month)}月`;
}

function monthHref(month: string, denied?: string, store?: string) {
  const query = new URLSearchParams();
  query.set("month", month);
  if (store && store !== "all") query.set("store", store);
  if (denied) query.set("denied", denied);
  return `/?${query.toString()}`;
}

function RankList({ rows }: { rows: RankRow[] }) {
  return (
    <ol className="ov-rank-list">
      {rows.map((row, index) => (
        <li key={row.name} className="ov-rank-item">
          <span className="ov-rank-pos">{index + 1}</span>
          <span className="ov-rank-name">{row.name}</span>
          <span className="ov-rank-amt">{groupMoney(row.amount)} 元</span>
        </li>
      ))}
    </ol>
  );
}

function EmptyPlot({ note }: { note: string }) {
  return (
    <div className="ov-plot">
      <span>暂无</span>
      <span className="ov-plot-note">{note}</span>
    </div>
  );
}

const DRAFT_SELECT =
  "person_name, user_id, as_of, base_amount, door_amount, online_amount, store_amount, accessories_amount, gross_amount, deduction_amount, net_amount, caliber";

async function loadPayrollTotals(month: string): Promise<RealtimeSalaryResponse | null> {
  const actor = await readSalaryActor();
  if (!actor.ok) return null;
  if (realtimeReadDecision({ month, authenticated: true, role: actor.role }) !== 200) return null;
  const extended = await actor.supabase
    .from("salary_realtime_draft")
    .select(`${DRAFT_SELECT}, subsidy_amount, bonus_amount`)
    .eq("month", month);
  let rows: SalaryRealtimeDraftRow[] = [];
  let handFill = true;
  if (extended.error) {
    if (!isMissingHandFillColumn(extended.error)) return null;
    const plain = await actor.supabase.from("salary_realtime_draft").select(DRAFT_SELECT).eq("month", month);
    if (plain.error) return null;
    rows = (plain.data ?? []) as SalaryRealtimeDraftRow[];
    handFill = false;
  } else {
    rows = (extended.data ?? []) as SalaryRealtimeDraftRow[];
  }
  const mistakes = await loadMistakeTotals(actor.supabase, month);
  if (!mistakes.ok) return null;
  return buildRealtimeSalary(month, rows, mistakes.rows, { handFill });
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; month?: string; store?: string }>;
}) {
  const { denied, month, store } = await searchParams;
  return (
    <main className="container calm no-enter overview-page">
      <Suspense fallback={<OverviewFallback denied={denied} />}>
        <OverviewContent denied={denied} monthParam={month} storeParam={store} />
      </Suspense>
    </main>
  );
}

function OverviewFallback({ denied }: { denied?: string }) {
  return (
    <>
      <div className="skel skel-eyebrow" />
      <h1 className="page-title">经营概览</h1>
      {denied ? <DeniedNotice /> : null}
      <SectionSkeleton />
    </>
  );
}

async function OverviewContent({
  denied,
  monthParam,
  storeParam,
}: {
  denied?: string;
  monthParam?: string;
  storeParam?: string;
}) {
  const user = await getCurrentUser();
  const { grantedIds } = await getMyBusinesses(user);
  const hasAihuishou = canAccessBusiness(grantedIds, "aihuishou");

  const sensitive = canSeeSensitive(user.role);
  const withData = hasAihuishou && sensitive;
  const canReadPayroll = hasAihuishou && (user.role === "owner" || user.role === "partner") && realMode(user);
  const rosterKnown = user.role === "owner" || user.role === "partner";
  const [combinedMetrics, storeMetrics, costs, allClaims, dbStores, salesTargets, employees] =
    await Promise.all([
      getMetrics("combined", user.role),
      hasAihuishou ? getStoreMetrics(user.role) : Promise.resolve({ rows: [] as MetricRow[], fromDb: false, unavailable: false }),
      withData ? getStoreCosts(user) : Promise.resolve<StoreCost[]>([]),
      hasAihuishou && user.role !== "partner"
        ? getExpenseClaims(user)
        : Promise.resolve<ExpenseClaim[]>([]),
      hasAihuishou ? getStores(user) : Promise.resolve<StoreOption[]>([]),
      hasAihuishou ? getMonthlySalesTargets(user) : Promise.resolve<MonthlySalesTargetRead>({ ok: true, rows: [] }),
      hasAihuishou && rosterKnown ? getEmployees(user) : Promise.resolve([]),
    ]);
  const rows = combinedMetrics.rows;
  const latest = rows[rows.length - 1];
  const calendarMonth = shanghaiYearMonth();
  const requested = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : null;
  const selected = requested ?? (user.demo && latest ? latest.month : calendarMonth);
  const metricsByScope = new Map<string, MetricRow[]>();
  for (const row of storeMetrics.rows) {
    const list = metricsByScope.get(row.scope) ?? [];
    list.push(row);
    metricsByScope.set(row.scope, list);
  }
  const roster =
    dbStores.length > 0
      ? dbStores
      : (["wanda", "friendship"] as const).map((id) => ({ id, name: STORE_LABEL[id] }));
  const realOwner = hasAihuishou && user.role === "owner" && realMode(user);
  const [payroll, sales, latestWrite, dailyYearRead] = await Promise.all([
    canReadPayroll ? loadPayrollTotals(selected) : Promise.resolve<RealtimeSalaryResponse | null>(null),
    hasAihuishou
      ? readDailySalesForOwner({ role: realOwner ? user.role : null, month: selected })
      : Promise.resolve(null),
    realOwner ? readLatestDailyWrite({ role: user.role }) : Promise.resolve(null),
    realOwner ? readDailyYearsForOwner({ role: user.role }) : Promise.resolve(null),
  ]);
  const dailyWrittenAt = latestWrite && latestWrite.ok ? latestWrite.writtenAt : null;
  const dailyYears = dailyYearRead && dailyYearRead.ok ? dailyYearRead.years : [];
  const pickerYears = compareYears({
    metricMonths: [...rows.map((row) => row.month), ...storeMetrics.rows.map((row) => row.month)],
    dailyMonths: dailyYears,
    costMonths: costs.map((cost) => cost.month),
    calendarYear: calendarMonth.slice(0, 4),
  });
  const selectedYear = selected.slice(0, 4);
  if (/^\d{4}$/.test(selectedYear) && !pickerYears.includes(selectedYear)) {
    pickerYears.push(selectedYear);
    pickerYears.sort();
  }
  const yearMonths = monthsOfYear(/^\d{4}$/.test(selectedYear) ? selectedYear : calendarMonth.slice(0, 4));
  const prevSelected = shiftMonth(selected, -1);
  const nextSelected = shiftMonth(selected, 1);
  const storeOptions: StoreOption[] = listOperatingStores({
    roster,
    metricScopes: [...metricsByScope.keys()],
    dailyNames: sales && sales.ok ? sales.detail.map((row) => row.store_name) : [],
    costScopes: costs.map((cost) => cost.scope),
    pinFirst: ["wanda", "friendship"],
    includeIdleRoster: true,
  });
  const targetStores: StoreOption[] = listOperatingStores({
    roster,
    pinFirst: ["wanda", "friendship"],
    includeIdleRoster: true,
  });
  const storeFilter = storeOptions.some((store) => store.id === storeParam) ? storeParam! : "all";
  const storeName = storeOptions.find((store) => store.id === storeFilter)?.name ?? null;
  const scopedRows = storeFilter === "all" ? rows : metricsByScope.get(storeFilter) ?? [];
  const scopedRow = scopedRows.find((row) => row.month === selected);
  const latestScoped = scopedRows[scopedRows.length-1];
  const salesView = sales && sales.ok
    ? presentDailySales(sales.detail, storeFilter === "all" ? null : storeName)
    : null;
  const hasDaily = Boolean(salesView && salesView.daily.length > 0);
  const dailyRecycle = hasDaily && salesView ? salesView.recycleStoreTotal : null;
  const dailyActual = dailyRecycle != null ? Number(dailyRecycle) : null;
  const achievement = recycleAchievement({
    targets: salesTargets.ok ? salesTargets.rows : [],
    employees,
    month: selected,
    storeId: storeFilter === "all" ? null : storeFilter,
    actual: dailyActual,
    rosterKnown,
  });
  const achievementText = !salesTargets.ok ? "暂不可用" : !achievement.rosterKnown
    ? "—"
    : achievement.target === null
      ? "未设定"
      : achievement.rate === null
        ? "暂无"
        : `${achievement.rate.toFixed(1)}%`;
  const achievementSub = !salesTargets.ok ? "目标暂时读不到" : !achievement.rosterKnown
    ? "在职名单不可见"
    : achievement.target === null
      ? "回收目标未设定"
      : `${storeName ? `${storeName} · ` : ""}目标 ${money(achievement.target)} 元`;
  const dailyOnline = hasDaily && salesView ? salesView.onlineTotal : null;
  const dailyNote = !realOwner
    ? user.demo
      ? "这份样例仅有月度汇总，没有逐日明细。"
      : "按日实绩仅老板可看"
    : !sales || !sales.ok
      ? "按日实绩暂时读不到"
      : sales.detail.length === 0
        ? "本月没有按日记录"
        : hasDaily
          ? ""
          : "本月没有该店的按日记录";
  const recyclePoints = hasDaily && salesView ? trendSeries(selected, salesView.daily, "recycle_store_amount") : [];
  const accessoryPoints = hasDaily && salesView ? trendSeries(selected, salesView.daily, "accessories_sales") : [];
  const hasRoster = Boolean(payroll && payroll.people.length > 0);
  const reportsHref = `/business/aihuishou/reports?month=${selected}#m-${selected}`;
  const salaryHref = hasRoster
    ? `/salary?month=${selected}#salary-people`
    : `/salary?month=${selected}`;
  const scope = monthLabel(selected)+" · "+(storeName??"全部门店");
  const previous = scopedRows.find(row=>row.month===prevSelected);
  const history = yearMonths.filter(month=>month<=selected).map(month=>{
    const row=scopedRows.find(item=>item.month===month);
    return {month,profit:row?.profit??null,orders:row?.orders??null,avg_profit:row?.avg_profit??null};
  });
  const compareHref = "/business/aihuishou/reports?view=compare&month="+selected;
  const monthReport = storeName ? compareHref : reportsHref;
  const indicators = [
    {key:"profit",label:storeName?"到店分润":"公司分润",icon:"money",unit:"元"},
    {key:"orders",label:"订单总量",icon:"bill",unit:"单"},
    {key:"avg_profit",label:"单均分润",icon:"up",unit:"元"},
    {key:"door_orders",label:"上门单量",icon:"store",unit:"单"},
  ] as const;
  const orders = scopedRow?.orders;
  const door = scopedRow?.door_orders;
  const storeSales = storeOptions.map(store=>({
    ...store,row:metricsByScope.get(store.id)?.find(row=>row.month===selected)
  })).filter(s=>storeFilter==="all" || s.id===storeFilter);
  const overdue = allClaims.filter(c=>isOverdueUnreimbursed(c.claim_date,c.status));
  const overdueTotal = overdue.reduce((sum,c)=>sum+Number(c.amount??0),0);
  const metricNote=user.demo?"演示汇总截至 "+(latest?.month??"暂无") : dailyWrittenAt?"按日实绩更新于 "+dailyWrittenAt:"月度经营汇总";

  return <>
    <header className="jc-heading">
      <div><h1 className="page-title">经营概览</h1>
      {hasAihuishou && <p>{metricNote}</p>}</div>
      {hasAihuishou && <Period month={selected} years={pickerYears} store={storeFilter} stores={storeOptions}
        previous={monthHref(prevSelected,undefined,storeFilter)} next={monthHref(nextSelected,undefined,storeFilter)}/>}
    </header>
    {denied && <DeniedNotice/>}
    {!hasAihuishou?<div className="card"><p className="empty">暂无已授权的业务，请联系老板开通。</p></div>:<>
    {!scopedRow && <p className="notice">{(storeName ? storeMetrics : combinedMetrics).unavailable?"月度数据暂时读不到。":"所选月份暂无经营汇总。"}
      {latestScoped && <Link href={monthHref(latestScoped.month,undefined,storeFilter)}> 查看 {latestScoped.month} 汇总 →</Link>}</p>}
    <div className="jc-metrics">
      {indicators.map(({key,label,icon,unit})=>{
        const n=scopedRow?.[key], before=previous?.[key];
        const delta = n!=null && before!=null && before!==0 ? 100*(n-before)/Math.abs(before):null;
        return <Link key={key} className="jc-stat" href={monthReport}>
          <div><span>{label}</span><i><Glyph name={icon} size={19}/></i></div>
          <strong>{unit==="元"?money2(n):int(n)}{n!=null&&<small>{unit}</small>}</strong>
          <footer>{delta!=null?<><span>较上月</span><b data-change={delta<0?"down":delta===0?"flat":"up"}>{delta<0?"↘ ":delta===0?"":"↗ "}{Math.abs(delta).toFixed(1)}%</b></>:n==null?"暂无记录":"暂无上月对比"}</footer>
        </Link>;
      })}
    </div>
    <div className="jc-split">
      <Trend key={scope} months={history}/>
      <section className="jc-panel jc-share">
        <header><h2>订单构成</h2><Link href={compareHref}>多店对比 <Glyph name="next" size={14}/></Link></header>
        {orders!=null && orders>0 && door!=null && door>=0 && door<=orders?<div className="jc-composition">
          <div className="jc-donut" style={{background:"conic-gradient(#17836c "+100*door/orders+"%,#a7dfc6 0)"}}>
            <div><strong>{int(orders)}</strong><span>总单量</span></div>
          </div>
          <div>{[door,orders-door].map((v,i)=><div className="jc-legend" key={i}>
            <i/>{i?"非上门":"上门"}<b>{int(v)} 单</b><span>{(v*100/orders).toFixed(1)}%</span>
          </div>)}</div>
        </div>:<p className="jc-empty">{orders===0?"当月无订单":storeName?"门店汇总未拆分上门单量":"暂无可用的订单分类"}{storeName&&<Link href={monthHref(selected)}>查看全部门店 →</Link>}</p>}
      </section>
    </div>
    <div className="jc-split jc-secondary">
      <section className="jc-panel jc-stores">
        <header><h2>门店经营</h2><span>到店口径</span></header>
        <div className="jc-store-row jc-store-head"><span>门店</span><span>单量</span><span>到店分润（元）</span><span>单均（元）</span></div>
        {storeSales.map(({id,name,row})=><Link key={id} className="jc-store-row" href={storeName?compareHref:monthHref(selected,undefined,id)}>
          <span><i><Glyph name="store" size={16}/></i>{name}</span><span>{int(row?.orders)}</span><b>{money2(row?.profit)}</b><span>{money2(row?.avg_profit)}</span>
        </Link>)}
        {overdue.length>0 && <Link className="jc-warning" href="/expenses?status=overdue"><Glyph name="alert" size={16}/><span>{user.role==="staff"?"本人":"全部门店及公司"} · 全部月份 · 待报销超 14 天 · 共 {overdue.length} 笔，{money2(overdueTotal)} 元</span><Glyph name="next" size={15}/></Link>}
      </section>
      <section className="jc-panel jc-shortcuts">
        <header><h2>业务明细</h2><span>{Number(selected.slice(5))} 月</span></header>
        <Detail label="目标达成" title="目标达成" scope={scope} icon="target" value={achievementText}>
          <p>{achievementSub}</p><h3>门店回收实绩 · {dailyRecycle==null?"暂无":groupMoney(dailyRecycle)+" 元"}</h3>
          {dailyRecycle==null && <p>{dailyNote}，暂不计算回收达成率。</p>}
          {!salesTargets.ok && <p>{salesTargets.reason==="missing_table"?TARGET_TABLE_MISSING_READ:TARGET_READ_UNAVAILABLE}</p>}
          {user.role==="owner"?<PersonStoreTargetForm key={scope} month={selected} stores={storeName?targetStores.filter(s=>s.id===storeFilter):targetStores} initialStore={storeName?storeFilter:undefined}
          people={employees.map(({id,person_name,employment_status})=>({id,person_name,employment_status}))}
          existing={salesTargets.ok?salesTargets.rows:[]} persist={realMode(user)} tableMissing={!salesTargets.ok&&salesTargets.reason==="missing_table"}/>:<p>目标由老板按门店和在职员工设置。</p>}
        </Detail>
        {(["accessories_sales","recycle_online_amount"] as const).map((key,i)=>{
          const amount=i===0?salesView?.accessoriesTotal:dailyOnline;
          return <Detail key={key} label={i===0?"配件销售":"网单回收"} title={i===0?"配件销售额":"网单回收（不含券）"} scope={scope} icon={i===0?"parts":"web"} value={hasDaily&&amount!=null?groupMoney(amount)+" 元":"暂无"}>
            {hasDaily&&salesView?<>{salesView.daily.map(d=><div className="jc-daily" key={d.day}>{d.day}<strong>{groupMoney(d[key])} 元</strong></div>)}</>:<EmptyPlot note={dailyNote}/>}
            <Link className="btn btn-ghost" href="/status">查看数据状态</Link>
          </Detail>;
        })}
      </section>
    </div>
    {sensitive && <div className="jc-panel jc-payroll">
      <h2>{user.demo?"工资样例":"全员工资"} <small>不按门店筛选</small></h2>
      <PayrollSummary key={selected} month={selected} demo={user.demo && hasAihuishou} href={salaryHref}
        gross={payroll?.people.length ? payroll.totals.gross : null}
        mistake={payroll?.people.length ? payroll.totals.mistake_total : null}/>
      <Link href={salaryHref}>工资明细 <Glyph name="next" size={14}/></Link>
    </div>}

    {hasDaily && salesView ? <>
      <div className="ov-charts">
        <section className="ov-panel"><div className="ov-panel-head"><h2>门店回收走势</h2><span>{groupMoney(salesView.recycleStoreTotal)} 元</span></div>
          <DailySalesChart points={recyclePoints} tone="recycle" label={scope+"门店回收"} note="空档表示未记录。"/></section>
        <section className="ov-panel"><div className="ov-panel-head"><h2>配件销售走势</h2><span>{groupMoney(salesView.accessoriesTotal)} 元</span></div>
          <DailySalesChart points={accessoryPoints} tone="parts" label={scope+"配件销售"} note="空档表示未记录。"/></section>
      </div>
      <div className="jc-ranks">
        {([["门店回收排名（不含网单）",salesView.storeRecycle],["员工回收排名（含网单）",salesView.personRecycle],["员工配件销售排名",salesView.personAccessories]] as const).map(([label,items])=>
          <section className="jc-panel" key={label}><h2>{label}</h2><RankList rows={items}/></section>)}
      </div>
    </> : null}
    </>}
  </>;
}
