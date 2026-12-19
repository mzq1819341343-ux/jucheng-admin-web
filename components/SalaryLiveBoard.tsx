"use client";

import { useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RealtimePayrollCard from "@/components/RealtimePayrollCard";
import SalaryDashboardCard, { SalaryData } from "@/components/SalaryDashboardCard";
import { shanghaiYearMonth } from "@/lib/salary-realtime";

function moveMonth(month: string, step: number) {
  const [year, part] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, part - 1 + step, 1));
  return next.toISOString().slice(0, 7);
}

export default function SalaryLiveBoard({ role }: { role: "owner" | "partner" }) {
  const router = useRouter();
  const requested = useSearchParams().get("month");
  const current = shanghaiYearMonth();
  const month = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : current;
  const confirmRef = useRef<() => boolean>(() => true);

  function commitMonth(next: string) {
    if (next === month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(next) || !confirmRef.current()) return;
    router.replace(`/salary?month=${next}`, { scroll: false });
  }

  return (
    <section className="salary-main" aria-label="实时工资">
      <div className="salary-toolbar">
        <h2 className="section-title">工资汇总 <span className="payroll-draft">草案</span></h2>
        <div className="payroll-when">
          <button type="button" aria-label="上个月" onClick={() => commitMonth(moveMonth(month, -1))}>‹</button>
          <label className="payroll-month">
            <span>{month.slice(0, 4)}年{Number(month.slice(5))}月</span>
            <input
              aria-label="工资月份"
              id="salary-live-month"
              type="month"
              value={month}
              onChange={(event) => commitMonth(event.target.value)}
            />
          </label>
          <button type="button" aria-label="下个月" onClick={() => commitMonth(moveMonth(month, 1))}>›</button>
          <button type="button" disabled={month === current} onClick={() => commitMonth(current)}>本月</button>
        </div>
      </div>
      <SalaryData key={month} month={month}>
        <SalaryDashboardCard month={month} metricsOnly />
        <RealtimePayrollCard role={role} month={month} confirmRef={confirmRef} />
      </SalaryData>
    </section>
  );
}
