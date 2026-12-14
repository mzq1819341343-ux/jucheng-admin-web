"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RealtimePayrollCard from "@/components/RealtimePayrollCard";
import SalaryDashboardCard from "@/components/SalaryDashboardCard";
import MonthField from "@/components/MonthField";
import { isYearMonth, shanghaiYearMonth } from "@/lib/salary-realtime";

export default function SalaryLiveBoard({ role, demo = false }: { role: "owner" | "partner"; demo?: boolean }) {
  const router = useRouter();
  const requested = useSearchParams().get("month");
  const [month, setMonth] = useState(isYearMonth(requested) ? requested : shanghaiYearMonth());
  const confirmRef = useRef<() => boolean>(() => true);

  function commitMonth(next: string) {
    setMonth(next);
    router.replace(`/salary?month=${next}#salary-people`, { scroll: false });
  }

  return (
    <section className="salary-main" aria-label="实时工资">
      <div className="salary-toolbar">
        <div className="field salary-month">
          <label htmlFor="salary-live-month">月份</label>
          <MonthField
            id="salary-live-month"
            value={month}
            onCommit={(next) => {
              if (!isYearMonth(next) || next === month) return;
              if (!confirmRef.current()) return;
              commitMonth(next);
            }}
          />
        </div>
      </div>
      <div className="salary-metrics-block">
        <h2 className="section-title">汇总</h2>
        <SalaryDashboardCard month={month} metricsOnly demo={demo} />
      </div>
      <RealtimePayrollCard role={role} summary="table" month={month} confirmRef={confirmRef} demo={demo} />
    </section>
  );
}
