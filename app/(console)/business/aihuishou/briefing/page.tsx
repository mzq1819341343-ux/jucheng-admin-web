import { Suspense } from "react";
import { SectionSkeleton } from "@/components/PageSkeleton";
import BriefingDesk from "@/components/BriefingDesk";
import { getCurrentUser, getStoreMetrics, getStores, realMode } from "@/lib/data";
import { readDailySalesForOwner } from "@/lib/daily-person-store-sales";
import { shanghaiYearMonth } from "@/lib/salary-realtime";
import { STORE_LABEL } from "@/lib/stores";
import { reconcileStores, type StoreSighting } from "@/lib/briefing";

export const dynamic = "force-dynamic";

export default function BriefingPage() {
  return (
    <main className="container no-enter calm studio-page briefing-page">
      <h1 className="page-title">经营通报</h1>
      <Suspense fallback={<SectionSkeleton />}>
        <BriefingBody />
      </Suspense>
    </main>
  );
}

async function BriefingBody() {
  const user = await getCurrentUser();
  if (user.role === "staff") {
    return <p className="page-desc">这一页给老板看经营通报和门店核对。</p>;
  }

  const [storeMetrics, dbStores] = await Promise.all([
    getStoreMetrics(user.role),
    getStores(user),
  ]);
  const calendarMonth = shanghaiYearMonth();
  const ownerLive = user.role === "owner" && realMode(user);
  const daily = ownerLive ? await readDailySalesForOwner({ role: user.role, month: calendarMonth }) : null;
  const registered = dbStores.length > 0
    ? dbStores
    : user.demo
      ? [
          { id: "wanda", name: STORE_LABEL.wanda },
          { id: "friendship", name: STORE_LABEL.friendship },
        ]
      : null;
  const sightings: StoreSighting[] = storeMetrics.rows.map((row) => ({ id: row.scope, name: null }));
  let dailyNote: string | null = "按日店名只有老板能看，这里按月度门店核对。";
  if (user.demo) dailyNote = "演示数据没有按日店名，这里按月度门店核对。";
  if (ownerLive && daily && daily.ok) {
    dailyNote = null;
    for (const row of daily.detail) sightings.push({ id: null, name: row.store_name });
  } else if (ownerLive) {
    dailyNote = "这个月的按日店名暂时读不到，这里按月度门店核对。";
  }
  const check = registered ? reconcileStores(registered, sightings) : null;

  return (
    <>
      <BriefingDesk canEdit={user.role === "owner"} />
      <h2 className="section-title">门店核对</h2>
      {dailyNote ? <p className="page-desc">{dailyNote}</p> : null}
      {!check ? (
        <div className="card"><p style={{ margin: 0 }}>门店名单没有读到，不能判断漏店或串店。</p></div>
      ) : (
        <div className="card briefing-check">
          <p><span>对得上</span><strong>{check.matched.length === 0 ? "暂无" : check.matched.map((store) => store.name).join("、")}</strong></p>
          <p><span>漏了的店</span><strong>{check.missing.length === 0 ? "没有" : check.missing.map((store) => store.name).join("、")}</strong></p>
          <p><span>不是登记的店</span><strong>{check.stray.length === 0 ? "没有" : check.stray.join("、")}</strong></p>
        </div>
      )}
      {storeMetrics.unavailable ? <p className="page-desc">月度门店暂时读不到。</p> : null}
    </>
  );
}
