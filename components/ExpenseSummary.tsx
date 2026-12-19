import type { ExpenseClaim, ExpenseMonthlyAgg } from "@/lib/data";
import { isOverdueUnreimbursed } from "@/lib/expenses";
import { money2, int } from "@/lib/format";
import { shanghaiYearMonth } from "@/lib/salary-realtime";

export default function ExpenseSummary(props: { rows: ExpenseMonthlyAgg[] } | { claims: ExpenseClaim[] }) {
  const month = shanghaiYearMonth();
  let overdue: number | null = null;
  let paid = 0, unpaid = 0, count = 0, total = 0;
  if ("claims" in props) {
    overdue = 0;
    for (const claim of props.claims) {
      const amount = Number(claim.amount);
      if (claim.status === "reimbursed") paid += amount;
      else unpaid += amount;
      if (isOverdueUnreimbursed(claim.claim_date, claim.status)) overdue++;
      if (claim.claim_date.startsWith(month)) { total += amount; count++; }
    }
  } else {
    for (const row of props.rows) {
      paid += row.reimbursed_total;
      unpaid += row.unreimbursed_total;
      if (row.month === month) { total = row.total; count = row.count; }
    }
  }
  return (
    <section className="ops-roles ops-expense-summary" aria-label="全部报销汇总">
      <div className="ops-panel is-current">
        <span>未报销合计</span>
        <strong>¥ {money2(unpaid)}</strong>
        <p className="ops-note">全部月份{overdue !== null && <> · <span className={overdue ? "ops-overdue" : ""}>超期 {overdue} 笔</span></>}</p>
      </div>
      <div className="ops-panel">
        <span>已报销合计</span>
        <strong>¥ {money2(paid)}</strong>
        <p className="ops-note">全部月份</p>
      </div>
      <div className="ops-panel">
        <span>本月发生额</span>
        <strong>{count ? "¥ " + money2(total) : "—"}</strong>
        <p className="ops-note">{month} · {count ? int(count) + " 笔" : "暂无记录"}</p>
      </div>
    </section>
  );
}
