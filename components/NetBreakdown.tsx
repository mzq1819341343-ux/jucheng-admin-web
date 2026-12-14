import { money2 } from "@/lib/format";
import { canSeeSensitive, getCurrentUser, getExpenseOperatingInput, getMetrics, getStoreCosts, getStoreMetrics, getStores } from "@/lib/data";
import { buildOperatingMetrics, type MonthlyOperating } from "@/lib/operating";
import { sumOperatingStoreProfit, listOperatingStores, type NamedStore } from "@/lib/store-catalog";
import { STORE_LABEL } from "@/lib/stores";

type Step = {
  label: string;
  note?: string;
  delta: number | null;
  cumulative: number;
  kind: "start" | "delta" | "total" | "final";
  pending?: boolean;
  pendingText?: string;
};

export async function NetBreakdownSection() {
  const user = await getCurrentUser();
  if (!canSeeSensitive(user.role)) return null;
  const [combined, storeMetrics, costs, expenseInput, dbStores] = await Promise.all([
    getMetrics("combined", user.role),
    getStoreMetrics(user.role),
    getStoreCosts(user),
    getExpenseOperatingInput(user),
    getStores(user),
  ]);
  const operating = buildOperatingMetrics({ metrics: combined.rows, storeCosts: costs, expenses: expenseInput });
  return (
    <NetBreakdown
      latest={operating.latestComplete}
      storeRows={storeMetrics.rows}
      roster={dbStores}
      costScopes={costs.map((cost) => cost.scope)}
    />
  );
}

function NetBreakdown({
  latest,
  storeRows,
  roster,
  costScopes,
}: {
  latest: MonthlyOperating | null;
  storeRows: readonly { month: string; scope: string; profit: number | null }[];
  roster: readonly NamedStore[];
  costScopes: readonly string[];
}) {
  const stores = listOperatingStores({
    roster: roster.length > 0 ? [...roster] : [
      { id: "wanda", name: STORE_LABEL.wanda },
      { id: "friendship", name: STORE_LABEL.friendship },
    ],
    metricScopes: storeRows.map((row) => row.scope),
    costScopes: [...costScopes],
    pinFirst: ["wanda", "friendship"],
  });
  const storeIds = stores.map((store) => store.id);
  const monthRows = latest
    ? storeRows.filter((row) => row.month === latest.month && storeIds.includes(row.scope))
    : [];
  const storeKnown = monthRows.length > 0 && monthRows.every((row) => typeof row.profit === "number");
  const storeProfit = latest && storeKnown ? sumOperatingStoreProfit(storeRows, latest.month, storeIds) : null;
  const wageKnown = latest?.wageCost != null;

  let steps: Step[] = [];
  if (latest && latest.profit !== null && latest.baseNetProfit !== null && latest.companyNetProfit !== null) {
    const doorProfit = storeProfit == null ? null : latest.profit - storeProfit;
    const wage = wageKnown ? latest.wageCost ?? null : null;
    const residual = storeProfit == null || wage == null ? null : storeProfit - wage - latest.baseNetProfit;
    const afterWage = storeProfit == null || wage == null ? null : storeProfit - wage;
    steps = [
      { label: "当月分润", delta: null, cumulative: latest.profit, kind: "start" },
      {
        label: "减：上门分润",
        delta: doorProfit == null ? null : -doorProfit,
        cumulative: storeProfit ?? latest.profit,
        kind: "delta",
        pending: storeProfit == null,
        pendingText: "待核算",
      },
      {
        label: "减：工资",
        delta: wage == null ? null : -wage,
        cumulative: afterWage ?? latest.profit,
        kind: "delta",
        pending: wage == null,
        pendingText: "待核算",
      },
      {
        label: "减：其余差额",
        delta: residual == null ? null : -residual,
        cumulative: latest.baseNetProfit,
        kind: "delta",
        pending: residual == null,
        pendingText: "待核算",
      },
      { label: "扣成本前净利", delta: null, cumulative: latest.baseNetProfit, kind: "total" },
      { label: "减：门店成本", delta: -latest.storeCosts, cumulative: latest.storeNetProfit ?? latest.baseNetProfit - latest.storeCosts, kind: "delta" },
      { label: "减：报销", delta: -latest.expenseTotal, cumulative: latest.companyNetProfit, kind: "delta" },
      { label: "公司净利", delta: null, cumulative: latest.companyNetProfit, kind: "final" },
    ];
  }

  const values = steps.map((step) => step.cumulative);
  const maxV = Math.max(0, ...values);
  const minV = Math.min(0, ...values);
  const span = maxV - minV || 1;
  const pos = (value: number) => ((value - minV) / span) * 100;

  return (
    <section id="net-breakdown">
      <h2 className="section-title">净利构成</h2>
      <p className="page-desc">{latest ? latest.month : "暂无完整月份"}</p>
      {steps.length > 0 ? (
        <div className="card">
          <div style={{ display: "grid", gap: 14 }}>
            {steps.map((step, index) => {
              const prev = index === 0 ? 0 : steps[index - 1].cumulative;
              const from = step.kind === "delta" ? Math.min(pos(prev), pos(step.cumulative)) : pos(Math.min(0, step.cumulative));
              const width = step.kind === "delta"
                ? Math.abs(pos(step.cumulative) - pos(prev))
                : Math.abs(pos(step.cumulative) - pos(0));
              const barColor = step.kind === "start" || step.kind === "final"
                ? "var(--gold)"
                : step.kind === "total"
                  ? "var(--muted)"
                  : "var(--negative)";
              const barBackground = step.pending
                ? "repeating-linear-gradient(45deg, var(--faint) 0 6px, transparent 6px 12px)"
                : barColor;
              return (
                <div key={step.label}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <span style={step.pending ? { color: "var(--faint)" } : undefined}>
                      {step.label}
                      {step.note ? <span className="kpi-sub" style={{ marginLeft: 8 }}>{step.note}</span> : null}
                    </span>
                    <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                      {step.pending ? (
                        step.pendingText ?? "—"
                      ) : (
                        <>
                          {step.delta !== null ? `−${money2(Math.abs(step.delta))} 元 · ` : ""}
                          累计 {money2(step.cumulative)} 元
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
                        opacity: step.pending ? 0.5 : step.kind === "delta" ? 0.55 : 1,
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
    </section>
  );
}
