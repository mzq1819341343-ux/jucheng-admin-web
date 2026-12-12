import { redirect } from "next/navigation";
import { getCurrentUser, getMetrics, getStoreMetrics, getStores, canSeeSensitive, getStoreCosts, getExpenseOperatingInput } from "@/lib/data";
import { buildOperatingMetrics } from "@/lib/operating";
import { money2 } from "@/lib/format";
import { STORE_LABEL } from "@/lib/stores";
import { listOperatingStores, sumOperatingStoreProfit } from "@/lib/store-catalog";

export const dynamic = "force-dynamic";

/**
 * 指令46 B4：净利构成（瀑布）。
 * 最新完整口径月份的分项链条，全部数字来自 monthly_metrics / store_costs /
 * expense_claims 与 lib/operating 单一核算函数；无法再拆的差额单列并注明。
 * 店员无净利权限：导航不渲染入口，直进重定向回总览。
 */
export default async function NetBreakdownPage() {
  const user = await getCurrentUser();
  if (!canSeeSensitive(user.role)) {
    redirect("/?denied=breakdown");
  }
  // 指令133 A2 瀑布：五路独立取数由串行 5 层改 Promise.all 一层，口径不变。
  const [combined, storeMetrics, costs, expenseInput, dbStores] = await Promise.all([
    getMetrics("combined", user.role),
    getStoreMetrics(user.role),
    getStoreCosts(user),
    getExpenseOperatingInput(user),
    getStores(user),
  ]);
  const operating = buildOperatingMetrics({ metrics: combined.rows, storeCosts: costs, expenses: expenseInput });
  const op = operating.latestComplete;
  const stores = listOperatingStores({
    roster: dbStores.length > 0 ? dbStores : [
      { id: "wanda", name: STORE_LABEL.wanda },
      { id: "friendship", name: STORE_LABEL.friendship },
    ],
    metricScopes: storeMetrics.rows.map((row) => row.scope),
    costScopes: costs.map((cost) => cost.scope),
    pinFirst: ["wanda", "friendship"],
  });

  const storeIds = stores.map((store) => store.id);
  const monthRows = op
    ? storeMetrics.rows.filter((row) => row.month === op.month && storeIds.includes(row.scope))
    : [];
  const storeKnown = monthRows.length > 0 && monthRows.every((row) => typeof row.profit === "number");
  const storeProfit = op && storeKnown ? sumOperatingStoreProfit(storeMetrics.rows, op.month, storeIds) : null;
  const wageKnown = op?.wageCost != null;

  type Step = { label: string; note?: string; delta: number | null; cumulative: number; kind: "start" | "delta" | "total" | "final"; pending?: boolean; pendingText?: string };
  let steps: Step[] = [];
  if (op && op.profit !== null && op.baseNetProfit !== null && op.companyNetProfit !== null) {
    const doorProfit = storeProfit == null ? null : op.profit - storeProfit;
    const wage = wageKnown ? op.wageCost ?? null : null;
    const residual = storeProfit == null || wage == null ? null : storeProfit - wage - op.baseNetProfit;
    const afterWage = storeProfit == null || wage == null ? null : storeProfit - wage;
    steps = [
      { label: "当月分润", delta: null, cumulative: op.profit, kind: "start" },
      {
        label: "减：上门分润",
        delta: doorProfit == null ? null : -doorProfit,
        cumulative: storeProfit ?? op.profit,
        kind: "delta",
        pending: storeProfit == null,
        pendingText: "待核算",
      },
      {
        label: "减：工资",
        delta: wage == null ? null : -wage,
        cumulative: afterWage ?? op.profit,
        kind: "delta",
        pending: wage == null,
        pendingText: "待核算",
      },
      {
        label: "减：其余差额",
        delta: residual == null ? null : -residual,
        cumulative: op.baseNetProfit,
        kind: "delta",
        pending: residual == null,
        pendingText: "待核算",
      },
      { label: "扣成本前净利", delta: null, cumulative: op.baseNetProfit, kind: "total" },
      { label: "减：门店成本", delta: -op.storeCosts, cumulative: op.storeNetProfit ?? op.baseNetProfit - op.storeCosts, kind: "delta" },
      { label: "减：报销", delta: -op.expenseTotal, cumulative: op.companyNetProfit, kind: "delta" },
      { label: "公司净利", delta: null, cumulative: op.companyNetProfit, kind: "final" },
    ];
  }

  const values = steps.map((s) => s.cumulative);
  const maxV = Math.max(0, ...values);
  const minV = Math.min(0, ...values);
  const span = maxV - minV || 1;
  const pos = (v: number) => ((v - minV) / span) * 100;

  return (
    <>
      <main className="container">
        <h1 className="page-title">净利构成</h1>
        <p className="page-desc">{op ? op.month : "暂无完整月份"}</p>

        {steps.length > 0 ? (
          <div className="card">
            <div style={{ display: "grid", gap: 14 }}>
              {steps.map((s, i) => {
                const prev = i === 0 ? 0 : steps[i - 1].cumulative;
                const from = s.kind === "delta" ? Math.min(pos(prev), pos(s.cumulative)) : pos(Math.min(0, s.cumulative));
                const width =
                  s.kind === "delta"
                    ? Math.abs(pos(s.cumulative) - pos(prev))
                    : Math.abs(pos(s.cumulative) - pos(0));
                const barColor =
                  s.kind === "start" || s.kind === "final"
                    ? "var(--gold)"
                    : s.kind === "total"
                      ? "var(--muted)"
                      : "var(--negative)";
                const barBackground = s.pending
                  ? "repeating-linear-gradient(45deg, var(--faint) 0 6px, transparent 6px 12px)"
                  : barColor;
                return (
                  <div key={i}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <span style={s.pending ? { color: "var(--faint)" } : undefined}>
                        {s.label}
                        {s.note ? <span className="kpi-sub" style={{ marginLeft: 8 }}>{s.note}</span> : null}
                      </span>
                      <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                        {s.pending ? (
                          s.pendingText ?? "—"
                        ) : (
                          <>
                            {s.delta !== null ? `−${money2(Math.abs(s.delta))} 元 · ` : ""}
                            累计 {money2(s.cumulative)} 元
                          </>
                        )}
                      </strong>
                    </div>
                    <div
                      aria-hidden
                      style={{
                        position: "relative",
                        height: 14,
                        borderRadius: 7,
                        background: "var(--border)",
                        opacity: 1,
                        marginTop: 6,
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          bottom: 0,
                          left: `${from}%`,
                          width: `${Math.max(1, width)}%`,
                          background: barBackground,
                          opacity: s.pending ? 0.5 : s.kind === "delta" ? 0.55 : 1,
                          borderRadius: 7,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="page-desc" style={{ marginTop: 16, marginBottom: 0 }}>缺门店或工资时显示待核算，不按 0 计算。</p>
          </div>
        ) : (
          <div className="card">
            <p className="empty">暂无可展示的净利构成：完整口径月份核算后自动生成。</p>
          </div>
        )}
      </main>
    </>
  );
}
