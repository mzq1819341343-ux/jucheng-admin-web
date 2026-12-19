"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useConsoleSession } from "@/components/ConsoleSession";
import { SalaryData, useSalaryData } from "@/components/SalaryDashboardCard";
import { money2 } from "@/lib/format";
import { salaryDashboardVisible } from "@/lib/salary-dashboard";
import { shanghaiYearMonth, shownAfterDeduction, showAccessoriesColumn } from "@/lib/salary-realtime";

export default function PersonMonthPage() {
  const { personKey } = useParams<{ personKey: string }>();
  const requested = useSearchParams().get("month");
  const month = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : shanghaiYearMonth();
  const session = useConsoleSession();
  const permitted = salaryDashboardVisible(session?.role);
  return (
    <main className="container calm no-enter salary-page person-month">
      <Link className="payroll-back" href={permitted ? `/salary?month=${month}#salary-people` : "/salary"}>
        ‹ 返回{permitted ? "按人草案" : "我的薪酬"}
      </Link>
      {!session ? <div className="skel skel-block" aria-hidden="true" /> : permitted ? (
        <SalaryData key={month} month={month}>
          <PersonDetails personKey={personKey} month={month} />
        </SalaryData>
      ) : <p className="empty">当前角色无权查看工资草案</p>}
    </main>
  );
}

function PersonDetails({ personKey, month }: { personKey: string; month: string }) {
  const { phase, payload, message, refresh } = useSalaryData();
  if (phase === "loading") return <div className="skel skel-block" aria-hidden="true" />;
  if (message) return (
    <div className="payroll-warning" role="alert">
      {message}
      <button type="button" className="btn btn-ghost" onClick={() => void refresh()}>重新读取</button>
    </div>
  );
  // 部分客户端导航会保留 URL 的中文百分号编码。优先匹配原值。
  const person = payload?.people.find(row => row.person_key === personKey)
    ?? payload?.people.find(row => encodeURIComponent(row.person_key) === personKey);
  if (!payload || !person) return <p className="empty">{month} 暂无该员工的工资草案</p>;
  const fields = [
    { label: "底薪", value: person.base },
    { label: "上门提成", value: person.door },
    { label: "线上提成", value: person.online },
    { label: "门店提成", value: person.store },
  ];
  if (showAccessoriesColumn(payload)) fields.push({ label: "配件提成", value: person.accessories });
  if (typeof person.subsidy === "number") fields.push({ label: "补贴", value: person.subsidy });
  if (typeof person.bonus === "number") fields.push({ label: "奖金", value: person.bonus });
  const after = shownAfterDeduction(person);
  return (
    <>
      <h1 className="page-title">{person.display_name} <span className="payroll-draft">{month} 工资草案</span></h1>
      <section className="payroll-person" aria-label="工资汇总">
        <div><span>应发（元）</span><strong>{money2(person.gross)}</strong></div>
        <div><span>失误扣款（元）</span><strong>{money2(person.mistake_total)}</strong></div>
        <div><span>扣后（元）</span><strong className={after < 0 ? "payroll-negative" : undefined}>{money2(after)}</strong></div>
      </section>
      <section className="payroll-breakdown">
        <h2 className="section-title">应发构成</h2>
        <dl>
          {fields.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{money2(value)} 元</dd>
            </div>
          ))}
        </dl>
        <p className="payroll-caption">台账只提供月度汇总，暂无按日明细。</p>
      </section>
    </>
  );
}
