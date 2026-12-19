import StatusReload from "@/components/StatusReload";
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
  failed: { text: "失败", cls: "tag tag-stale" },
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
  const { logs, fromDb } = sensitive ? await getFetchLogs() : { logs: [], fromDb: false };
  const freshness = await freshnessPromise;
  const detailRows = await detailPromise;
  await bizPromise;
  const visibleLogs = (fromDb || user.demo) ? logs.filter(log => !isRetiredBaseline(log)) : [];
  const autoLogs = visibleLogs.filter(log => log.source === "aihuishou_auto_fetch");
  const refreshMarker = await getFetchRefreshMarker(user, { logs: autoLogs, fromDb });
  const canReadRuns = sensitive;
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
  const metricMonths = liveMetrics ? metricsRes.rows.map(row => row.month).sort() : [];
  const latestMetric = metricMonths.length > 0 ? metricMonths[metricMonths.length - 1] : null;
  const wageMonths = liveMetrics
    ? metricsRes.rows.filter((row) => row.wage_cost != null).map(row => row.month).sort()
    : [];
  const latestWage = wageMonths.length > 0 ? wageMonths[wageMonths.length - 1] : null;
  const metricSpan = formatMonthSpan(metricMonths);
  const dailyDayText = user.demo ? "演示环境无按日记录" : !dailyDay?.ok ? "暂时读不到" : dailyDay.day ? "最近写入时间未知" : "暂无按日记录";
  const dailyWriteText = ownerLive && dailyWrite && dailyWrite.ok ? dailyWrite.writtenAt : null;
  const fetchView = fetchRuns && fetchRuns.ok ? fetchRuns.view : null;
  const needsReauth = refreshMarker.needLogin || fetchView?.needsReauth === true;
  const successLog = autoLogs.find((log) => log.status === "success");
  const staleDays = user.demo || !fromDb ? null : stalenessDays(successLog ? String(successLog.created_at) : null);
  const fetchStatusText = user.demo
    ? "演示环境未执行抓取"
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
  const salaryUpdated = fmtTime(freshness.salaryRules);
  const costUpdated = fmtTime(freshness.storeCosts);

  const history = visibleLogs.map(log => ({
    ...log, when: fmtTime(log.created_at),
    label: STATUS_LABEL[log.status] ?? { text: "未知", cls: "tag" },
  }));
  const sources: { name: string; state: string; detail: string; tone?: string }[] = [
    {
      name: "月度经营数据",
      state: latestMetric ? `截至 ${latestMetric}` : "暂无数据",
      detail: latestMetric ? `覆盖 ${metricSpan}，共 ${metricMonths.length} 个月。` : "尚未取得月度经营汇总。",
      tone: latestMetric ? "ok" : "pending",
    },
  ];

  if (sensitive) {
    const taskState = fetchView?.latestStatus ?? autoLogs[0]?.status;
    const taskLabel = taskState ? STATUS_LABEL[taskState] : null;
    sources.push({
      name: "自动抓取",
      state: user.demo ? "演示环境" : needsReauth ? "待重新登录" : taskLabel?.text ?? "暂无记录",
      detail: [fetchStatusText, refreshMarker.lastSuccessAt && `最近成功于 ${refreshMarker.lastSuccessAt}`].filter(Boolean).join("。"),
      tone: !user.demo && !needsReauth && taskState === "success" ? "ok" : taskState === "failed" ? "error" : "pending",
    }, {
      name: "工资人效汇总",
      state: latestWage ? `截至 ${latestWage}` : "暂缺",
      detail: "按月汇总工资成本、工资占比和人均表现。",
      tone: latestWage ? "ok" : "pending",
    });
  }
  if (user.role === "owner") {
    const name = "工资明细对账";
    if (freshness.demo || user.demo) {
      sources.push({ name, state: "演示环境", detail: "未执行实际工资对账。" });
    } else if (!detailRows.length) {
      sources.push({ name, state: "未导入", detail: "导入工资明细后，逐月核对工资汇总。", tone: "pending" });
    } else {
      // 每个月都要有真实汇总且分毫不差，不能让两个月的正负差额互相抵消。
      const wages = new Map(metricsRes.fromDb ? metricsRes.rows.map(r => [r.month, r.wage_cost]) : []);
      const details = Object.entries(salaryDetailByMonth(detailRows));
      const differences: string[] = [];
      const missing: string[] = [];
      for (const [month, total] of details) {
        const wage = wages.get(month);
        if (wage == null) {
          missing.push(month);
        } else {
          const diff = Math.round(total * 100) - Math.round(wage * 100);
          if (diff !== 0) differences.push(`${month} 差额 ${money2(diff / 100)} 元`);
        }
      }
      const matched = details.length - missing.length - differences.length;
      sources.push({
        name,
        state: differences.length ? "有差额" : missing.length ? "待核对" : "已对平",
        tone: differences.length ? "error" : missing.length ? "pending" : "ok",
        detail: [
          `明细覆盖 ${details.length} 个月，已对平 ${matched} 个月。`,
          differences.length ? differences.join("、") + "。" : "",
          missing.length ? `缺少月度汇总：${missing.join("、")}。` : "",
        ].join(""),
      });
    }
  }
  if (sensitive) {
    for (const [name, time] of [["工资规则", salaryUpdated], ["门店成本", costUpdated]] as const) {
      sources.push({
        name,
        state: freshness.demo ? "演示环境" : time ? "已录入" : "暂未取得",
        detail: time ? `最近更新于 ${time}` : "由老板手动维护。",
        tone: time ? "ok" : undefined,
      });
    }
  }
  return (
    <main className="container ops-page status-page">
      <div className="ops-heading">
        <h1 className="page-title">数据刷新状态</h1>
        <StatusReload />
      </div>
      {user.demo && <p className="ops-note">本页使用演示数据，刷新仅重新读取示例。所有时间均为北京时间。</p>}
      {!user.demo && <p className="ops-note">所有时间均为北京时间。刷新页面只读取状态，不会发起抓取。</p>}
      {sensitive && needsReauth && (
        <p className="ops-warning">请老板重新登录爱回收后台。{fetchView?.detail || ""}</p>
      )}
      {sensitive && staleDays != null && (
        <p className="ops-warning">距离上次有记录的成功抓取已过 {staleDays} 天。请检查最近的任务状态和业务数据日期。</p>
      )}

      <section className="ops-panel ops-freshness" aria-label="数据覆盖">
        <div>
          <span>最新经营月份</span>
          <strong>{latestMetric || "暂无"}</strong>
          <p className="ops-note">{metricMonths.length ? `共覆盖 ${metricMonths.length} 个月` : "待更新"}</p>
        </div>
        {user.role === "owner" && (
          <div>
            <span>按日实绩</span>
            <strong>{dailyDay?.ok && dailyDay.day ? dailyDay.day : "—"}</strong>
            <p className="ops-note">{dailyWriteText ? `最近写入 ${dailyWriteText}` : dailyDayText}</p>
          </div>
        )}
        {sensitive && (
          <div>
            <span>最近一次成功抓取</span>
            <strong>{refreshMarker.lastSuccessAt || "—"}</strong>
            <p className="ops-note">{fetchStatusText}</p>
          </div>
        )}
      </section>
      <h2 className="section-title">数据源</h2>
      <section className="ops-panel ops-sources">
        {sources.map(item => (
          <div className="ops-source" key={item.name}>
            <strong>{item.name}</strong>
            <span className={`ops-badge ops-${item.tone ?? "neutral"}`}>{item.state}</span>
            <p className="ops-note">{item.detail}</p>
          </div>
        ))}
      </section>
      {sensitive && (
        <>
          <h2 className="section-title">最近记录</h2>
          <section className="ops-panel">
            {!history.length ? <p className="ops-note">暂无抓取记录</p> : (
              <table className="ops-table">
                <thead><tr><th>时间</th><th>来源</th><th>状态</th><th>说明</th></tr></thead>
                <tbody>
                  {history.map((log, index) => (
                    <tr key={index}>
                      <td data-label="时间">{log.when || "—"}</td>
                      <td data-label="来源">{sourceLabel(log.source)}</td>
                      <td data-label="状态"><span className={log.label.cls}>{log.label.text}</span></td>
                      <td data-label="说明">{log.message || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </main>
  );
}
