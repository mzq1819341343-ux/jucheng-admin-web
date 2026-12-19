import loadable from "next/dynamic";
import ExpenseAggExport from "@/components/ExpenseAggExport";
import ExpenseSummary from "@/components/ExpenseSummary";
import { getCurrentUser, getExpenseClaims, getExpenseMonthlyAgg } from "@/lib/data";
import { money2, int } from "@/lib/format";

const ExpenseManager = loadable(() => import("@/components/ExpenseManager"), {
  loading: () => <div className="skel skel-block" aria-hidden="true" />,
});

export const dynamic = "force-dynamic";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const [user, { status }] = await Promise.all([getCurrentUser(), searchParams]);
  const initialStatusFilter = status === "overdue" || status === "unreimbursed" || status === "reimbursed" ? status : "all";

  if (user.role === "partner") {
    const rows = await getExpenseMonthlyAgg(user);
    return (
      <main className="container ops-page expenses-page">
        <div className="ops-heading">
          <h1 className="page-title">报销台账</h1>
          <span className="ops-badge">公司汇总 · 只读</span>
        </div>
        <ExpenseSummary rows={rows} />
        <h2 className="section-title">按月汇总</h2>
        <section className="ops-panel">
          <p className="ops-note">已报销和未报销的费用都计入发生月份。以下金额单位为元。</p>
          {!rows.length ? <p className="ops-empty">暂无报销汇总。</p> : (
            <table className="ops-table ops-monthly">
              <thead><tr><th>月份</th><th>合计</th><th>已报销</th><th>未报销</th><th>笔数</th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.month}>
                    <td data-label="月份">{r.month}</td>
                    <td data-label="合计">{money2(r.total)}</td>
                    <td data-label="已报销">{money2(r.reimbursed_total)}</td>
                    <td data-label="未报销">{money2(r.unreimbursed_total)}</td>
                    <td data-label="笔数">{int(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ExpenseAggExport rows={rows} />
        </section>
      </main>
    );
  }

  const claims = await getExpenseClaims(user);
  return (
    <main className="container ops-page expenses-page">
      <ExpenseManager
        key={`${user.role}-${user.id}-${initialStatusFilter}`}
        initialClaims={claims}
        demo={user.demo}
        role={user.role}
        userId={user.id}
        claimantName={user.displayName ?? user.email}
        initialStatusFilter={initialStatusFilter}
      />
    </main>
  );
}
