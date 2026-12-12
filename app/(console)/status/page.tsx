import type { ReactNode } from "react";
import {
  getCurrentUser,
  getFetchLogs,
  getFetchRefreshMarker,
  canSeeSensitive,
  getConfigFreshness,
  getSalaryDetailImport,
  getMetrics,
  getMyBusinesses,
  realMode,
  salaryDetailByMonth,
} from "@/lib/data";
import { formatMonthSpan } from "@/lib/compare-months";
import { formatBeijingMinute, readLatestDailyDay, readLatestDailyWrite } from "@/lib/daily-person-store-sales";
import { readRecentFetchRuns, stalenessDays } from "@/lib/fetch-run-status";
import { money2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  aihuishou_cockpit_v3_3: "爱回收经营汇总",
  aihuishou_auto_fetch: "爱回收自动抓取",
  salary_detail_import: "工资明细",
  store_costs: "门店成本",
};

function sourceLabel(source: string) {
  return SOURCE_LABEL[source] ?? "其他记录";
}

function isRetiredBaseline(log: { source: string; created_at: string }) {
  const stamp = String(log.created_at);
  return stamp.startsWith("2026-10-26")
    && (log.source === "aihuishou_cockpit_v3_3" || log.source === "aihuishou_auto_fetch");
}

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  success: { text: "成功", cls: "tag tag-ok" },
  pending: { text: "待启用", cls: "tag tag-pending" },
  need_user_login: { text: "待登录", cls: "tag tag-pending" },
  failed: { text: "失败", cls: "tag" },
  skipped: { text: "跳过", cls: "tag" },
  queued: { text: "排队", cls: "tag tag-pending" },
  running: { text: "进行中", cls: "tag tag-pending" },
};

export default async function StatusPage() {
  const user = await getCurrentUser();
  const sensitive = canSeeSensitive(user.role);
  // 指令133 A2 瀑布：日志 / 配置新鲜度 / 工资明细（仅老板）三路独立，先同批启动、
  // 再依次 await（启动即并发，串行深度一层）；Nav 的板块查询同批预热请求级缓存。
  // 刷新标记改吃已取回的日志（免其内部再发一次同一查询）。
  const freshnessPromise = getConfigFreshness(user);
  const detailPromise = user.role === "owner" ? getSalaryDetailImport(user) : Promise.resolve([]);
  const bizPromise = getMyBusinesses(user);
  const { logs, fromDb } = await getFetchLogs();
  const freshness = await freshnessPromise;
  const detailRows = await detailPromise;
  await bizPromise;
  // 指令74 A4 督工裁定（方向①）：真实模式下库里无抓取记录
  // （!fromDb 且非演示）时，记录节显式呈空态，与同页刷新标记的
  // 「暂无抓取记录」口径一致，不再渲染 FALLBACK 两行兜底；
  // 演示模式与 fromDb 为真时仍按 logs 原样渲染，不误伤。
  const fetchLogsEmpty = !fromDb && !user.demo;
  const refreshMarker = await getFetchRefreshMarker(user, { logs, fromDb });
  const canReadRuns = user.role === "owner" || user.role === "partner";
  const ownerLive = user.role === "owner" && realMode(user);
  const [metricsRes, dailyDay, dailyWrite, fetchRuns] = await Promise.all([
    getMetrics("combined", user.role),
    ownerLive ? readLatestDailyDay({ role: user.role }) : Promise.resolve(null),
    ownerLive ? readLatestDailyWrite({ role: user.role }) : Promise.resolve(null),
    canReadRuns
      ? readRecentFetchRuns({
          role: realMode(user) ? user.role : null,
          logsNeedLogin: refreshMarker.needLogin,
        })
      : Promise.resolve(null),
  ]);
  const liveMetrics = metricsRes.fromDb || user.demo;
  const metricMonths = liveMetrics ? metricsRes.rows.map((row) => row.month) : [];
  const latestMetric = metricMonths.length > 0 ? metricMonths[metricMonths.length - 1] : null;
  const wageMonths = liveMetrics
    ? metricsRes.rows.filter((row) => row.wage_cost != null).map((row) => row.month)
    : [];
  const latestWage = wageMonths.length > 0 ? wageMonths[wageMonths.length - 1] : null;
  const metricSpan = formatMonthSpan(metricMonths);
  const dailyDayText = !ownerLive
    ? user.demo
      ? "演示模式不读按日表"
      : user.role === "owner"
        ? "暂时读不到"
        : "仅老板可看"
    : !dailyDay || !dailyDay.ok
      ? "暂时读不到"
      : dailyDay.day ?? "暂无按日记录";
  const dailyWriteText = ownerLive && dailyWrite && dailyWrite.ok ? dailyWrite.writtenAt : null;
  const fetchView = fetchRuns && fetchRuns.ok ? fetchRuns.view : null;
  const needsReauth = refreshMarker.needLogin || fetchView?.needsReauth === true;
  const successLog = logs.find((log) => log.status === "success");
  const staleDays = user.demo || !fromDb ? null : stalenessDays(successLog ? String(successLog.created_at) : null);
  const fetchStatusText = user.demo
    ? "演示数据"
    : !canReadRuns
      ? "当前角色不查看抓取"
      : !fetchRuns || !fetchRuns.ok
        ? "抓取状态暂时读不到"
        : fetchView && fetchView.count > 0
          ? `最近任务 ${fetchView.latestMonth ?? "—"} · ${STATUS_LABEL[fetchView.latestStatus ?? ""]?.text ?? "未知"} · ${fetchView.latestAt ?? "时间未返回"}`
          : "还没有抓取任务";
  const fmtTime = (v: string | null) => {
    if (!v) return null;
    return formatBeijingMinute(v) ?? (!v.includes("T") ? v.slice(0, 16) : null);
  };
  const configUpdated =
    [fmtTime(freshness.salaryRules), fmtTime(freshness.storeCosts)]
      .filter((v): v is string => !!v)
      .sort()
      .pop() ?? null;

  // 指令51：工资 0.01 校验从首页移到状态页——按 salary_detail_import 与月度汇总
  // 的实际对账结果生成（明细仅老板可读；差额月份逐个列出，不写死任何数字）。
  // 指令58 A3 裁定：对账行仅老板渲染；合伙人 / 店员整行不渲染（不挂「仅老板可见」占位）。
  let wageRecon: { tag: ReactNode; desc: string } | null = null;
  if (user.role !== "owner") {
    wageRecon = null;
  } else if (freshness.demo) {
    wageRecon = { tag: <span className="tag tag-pending">演示数据</span>, desc: "演示模式不做实际对账。" };
  } else {
    if (detailRows.length === 0) {
      wageRecon = {
        tag: <span className="tag tag-pending">明细未导入</span>,
        desc: "工资实表明细尚未导入，暂无对账结果；年回报工资项按月度汇总。",
      };
    } else {
      const { rows: combined } = await getMetrics("combined", user.role);
      const wageMap = new Map(combined.map((r) => [r.month, r.wage_cost ?? null]));
      const byMonth = salaryDetailByMonth(detailRows);
      let totalDiff = 0;
      const diffMonths: string[] = [];
      for (const [m, v] of Object.entries(byMonth)) {
        const w = wageMap.get(m);
        if (w === null || w === undefined) continue;
        const d = Math.round((v - w) * 100) / 100;
        totalDiff = Math.round((totalDiff + d) * 100) / 100;
        if (d !== 0) diffMonths.push(m);
      }
      const monthCount = Object.keys(byMonth).length;
      wageRecon =
        totalDiff === 0
          ? {
              tag: <span className="tag tag-ok">已对平</span>,
              desc: `实表明细覆盖 ${monthCount} 个月，与月度工资汇总逐月对账，差额 0.00 元。`,
            }
          : {
              tag: <span className="tag tag-pending">有差额</span>,
              desc: `实表明细覆盖 ${monthCount} 个月，与月度工资汇总差额 ${money2(totalDiff)} 元（差异月份：${diffMonths.join("、") || "—"}）；明细逐行与差额来源见「工资」页对账表。`,
            };
    }
  }

  return (
    <>
      <main className="container status-page">
        <h1 className="page-title">数据刷新状态</h1>

        {sensitive && needsReauth ? (
          <div className="notice">
            抓取登录需要重新认证。请老板本人登录爱回收后台后再抓取，不要把密码发到聊天里。
            {fetchView?.detail ? ` 最近失败说明：${fetchView.detail}` : ""}
          </div>
        ) : null}

        <h2 className="section-title">数据覆盖</h2>
        <div className="card table-wrap">
          <table className="report">
            <tbody>
              <tr>
                <td style={{ textAlign: "left", whiteSpace: "nowrap" }}>月度汇总</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  {latestMetric ? (
                    <>
                      <span className="tag tag-ok">最新 {latestMetric}</span> 覆盖 {metricSpan}
                      {user.demo ? "（演示数据）" : ""}
                    </>
                  ) : (
                    <span className="tag tag-pending">数据库暂无月度汇总</span>
                  )}
                </td>
              </tr>
              <tr>
                <td style={{ textAlign: "left", whiteSpace: "nowrap" }}>按日实绩</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  最新日期 {dailyDayText}
                  {dailyWriteText ? ` · 最后写入 ${dailyWriteText}` : ""}
                </td>
              </tr>
              <tr>
                <td style={{ textAlign: "left", whiteSpace: "nowrap" }}>抓取任务</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  {needsReauth ? <span className="tag tag-pending">待重新登录</span> : null} {fetchStatusText}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h2 className="section-title">数据源</h2>
        <div className="card table-wrap">
          <table className="report">
            <thead>
              <tr>
                <th>数据源</th>
                <th>最近状态</th>
                <th>刷新方式</th>
                <th style={{ textAlign: "left" }}>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>爱回收经营汇总</td>
                <td>
                  {latestMetric ? (
                    <span className="tag tag-ok">已更新至 {latestMetric}</span>
                  ) : (
                    <span className="tag tag-pending">暂无</span>
                  )}
                </td>
                <td>{metricsRes.fromDb ? "数据库" : user.demo ? "演示数据" : "未读到库"}</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  {latestMetric ? `覆盖 ${metricSpan}` : "暂无月份"}
                </td>
              </tr>
              <tr>
                <td>爱回收自动抓取</td>
                <td>
                  {needsReauth ? (
                    <span className="tag tag-pending">待重新登录</span>
                  ) : staleDays != null ? (
                    <span className="tag tag-stale">已停摆 {staleDays} 天</span>
                  ) : fetchView && fetchView.latestStatus ? (
                    <span className={STATUS_LABEL[fetchView.latestStatus]?.cls ?? "tag"}>
                      {STATUS_LABEL[fetchView.latestStatus]?.text ?? "未知"}
                    </span>
                  ) : (
                    <span className="tag tag-pending">{refreshMarker.hasLogs ? "见下方记录" : "暂无记录"}</span>
                  )}
                </td>
                <td>自动抓取</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  {staleDays != null ? `已停摆 ${staleDays} 天。` : ""}
                  {needsReauth ? "需要重新登录后再抓。" : fetchStatusText}
                </td>
              </tr>
              <tr>
                <td>工资人效汇总</td>
                <td>
                  {latestWage ? (
                    <span className="tag tag-ok">已更新至 {latestWage}</span>
                  ) : (
                    <span className="tag tag-pending">暂无工资汇总</span>
                  )}
                </td>
                <td>手动导入（仅汇总）</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  只存按月汇总（工资成本、占比、人均），工资原表与个人明细不进本站、不进仓库。
                </td>
              </tr>
              {wageRecon ? (
                <tr>
                  <td>工资明细对账（实表 vs 月度汇总）</td>
                  <td>{wageRecon.tag}</td>
                  <td>导入后自动对账</td>
                  <td style={{ textAlign: "left", whiteSpace: "normal" }}>{wageRecon.desc}</td>
                </tr>
              ) : null}
              <tr>
                <td>工资体系 / 门店成本配置</td>
                <td>
                  {freshness.demo ? (
                    <span className="tag tag-pending">演示数据</span>
                  ) : configUpdated ? (
                    <span className="tag tag-ok">已录入</span>
                  ) : (
                    <span className="tag tag-pending">暂无录入</span>
                  )}
                </td>
                <td>老板人工录入</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                  最近更新：
                  {freshness.demo
                    ? "演示数据"
                    : user.role === "staff"
                      ? "—"
                      : configUpdated ?? "暂无录入"}
                  。工资体系在「工资」页配置、门店成本在「门店成本」页录入；无自动抓取，更新时间以人工录入为准。
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 指令57 自扫：抓取日志整节仅老板 / 合伙人渲染；店员不再出「无权限」占位卡。 */}
        {sensitive ? (
          <>
          <h2 className="section-title">最近记录</h2>
          {fetchLogsEmpty || logs.every((log) => isRetiredBaseline(log)) ? (
            <div className="card">
              <p className="empty">暂无抓取记录</p>
            </div>
          ) : (
          <div className="card table-wrap">
            <table className="report">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>来源</th>
                  <th>状态</th>
                  <th style={{ textAlign: "left" }}>信息</th>
                </tr>
              </thead>
              <tbody>
                {logs.filter((log) => !isRetiredBaseline(log)).map((l, i) => {
                  const shown = fmtTime(String(l.created_at)) ?? "—";
                  const staleRow = l.status === "success" && staleDays != null;
                  const demoRow = user.demo && !fromDb;
                  const label = staleRow
                    ? { text: `已停摆 ${staleDays} 天`, cls: "tag tag-stale" }
                    : demoRow
                      ? { text: "演示", cls: "tag tag-pending" }
                      : STATUS_LABEL[l.status] ?? { text: "未知", cls: "tag" };
                  return (
                  <tr key={i}>
                    <td>{shown}</td>
                    <td>{sourceLabel(l.source)}</td>
                    <td>
                      <span className={label.cls}>{label.text}</span>
                    </td>
                    <td style={{ textAlign: "left", whiteSpace: "normal" }}>{l.message ?? "—"}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          </>
        ) : null}
      </main>
    </>
  );
}
