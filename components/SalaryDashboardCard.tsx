"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import KpiCard from "@/components/KpiCard";
import { useConsoleSession } from "@/components/ConsoleSession";
import { readSalaryPreview } from "@/components/SalaryPreview";
import { money2 } from "@/lib/format";
import { dashboardHeadcount } from "@/lib/salary-dashboard";
import { SALARY_REALTIME_REFRESH_EVENT } from "@/lib/salary-realtime-refresh";
import { shownAfterDeduction, type RealtimeSalaryResponse } from "@/lib/salary-realtime";

type Snapshot = {
  phase: "loading" | "ready" | "error";
  payload: RealtimeSalaryResponse | null;
  message: string;
};
type SalaryState = Snapshot & {
  demo: boolean;
  refresh: () => Promise<void>;
};

const SalaryContext = createContext<SalaryState | null>(null);
const loading: Snapshot = { phase: "loading", payload: null, message: "" };

export function useSalaryData() {
  const data = useContext(SalaryContext);
  if (!data) throw new Error("缺少工资数据");
  return data;
}

/** 合计、个人明细、导出共用同一份只读快照，切换月份时由父级 key 重建。 */
export function SalaryData({ month, children }: { month: string; children: ReactNode }) {
  const session = useConsoleSession();
  const demo = session?.demo;
  const [state, setState] = useState<Snapshot>(loading);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (demo === undefined) return;
    pending.current?.abort();
    const ctrl = new AbortController();
    pending.current = ctrl;
    const { signal } = ctrl;
    const fail = (message: string, clear = false) => {
      if (signal.aborted) return;
      setState(prev => prev.payload && !clear
        ? { ...prev, message: "刷新失败，当前显示的是上次读取的草案。" }
        : { phase: "error", payload: null, message });
    };
    try {
      if (demo) {
        setState({ phase: "ready", message: "", payload: readSalaryPreview(month) });
        return;
      }
      const res = await fetch(`/api/salary/realtime?month=${encodeURIComponent(month)}`, {
        cache: "no-store",
        signal,
      });
      if (res.status === 401) return fail("登录已失效，请重新登录", true);
      if (res.status === 403) return fail("当前角色无权查看实时工资草案", true);
      const body = await res.json();
      if (signal.aborted) return;
      if (body?.error === "mistake totals unavailable") return fail("失误扣款合计暂不可用");
      if (!res.ok || body?.month !== month || !Array.isArray(body?.people) || !body?.totals) {
        return fail("工资草案读取失败");
      }
      setState({ phase: "ready", message: "", payload: body });
    } catch {
      fail("工资草案读取失败");
    }
  }, [month, demo]);

  useEffect(() => {
    void refresh();
    window.addEventListener(SALARY_REALTIME_REFRESH_EVENT, refresh);
    return () => {
      pending.current?.abort();
      window.removeEventListener(SALARY_REALTIME_REFRESH_EVENT, refresh);
    };
  }, [refresh]);

  return (
    <SalaryContext.Provider value={{ ...state, refresh, demo: !!demo }}>
      {children}
    </SalaryContext.Provider>
  );
}

export default function SalaryDashboardCard({ month, metricsOnly }: { month: string; metricsOnly: boolean }) {
  const { phase, payload } = useSalaryData();
  if (phase === "loading") return <div className="skel skel-block" aria-hidden="true" />;
  if (!payload || payload.people.length === 0) return null;
  const { totals, people } = payload;
  const afterTotal = shownAfterDeduction(totals);
  return (
    <div aria-label={`${month} 工资汇总`} className={metricsOnly ? "kpi-row salary-metrics" : "kpi-row"}>
      <KpiCard label="应发合计" value={money2(totals.gross)} unit="元" />
      <KpiCard label="失误扣款" value={money2(totals.mistake_total ?? 0)} unit="元" />
      <KpiCard label="扣后合计" value={money2(afterTotal)} unit="元" tone={afterTotal < 0 ? "negative" : "positive"} />
      <KpiCard label="计薪人数" value={String(dashboardHeadcount(people))} unit="人" />
    </div>
  );
}
