"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_ALERTS,
  DEFAULT_SLOTS,
  type AlertRule,
  type BriefingSlot,
  alertStatus,
  bindCodeText,
  briefingGlance,
  cleanGroupName,
  sanitizeAlerts,
  sanitizeSlots,
  shanghaiClock,
} from "@/lib/briefing";
import {
  dueJobs,
  executeDryRun,
  formatDuration,
  isRunReceipt,
  soonestNext,
  type RunJob,
  type RunReceipt,
} from "@/lib/briefing-run";
import { qrSvg } from "@/lib/qr-matrix";

const STORAGE_KEY = "jucheng-briefing-preview";

interface DeskState {
  slots: BriefingSlot[];
  alerts: AlertRule[];
  groupName: string;
  bindCode: string | null;
  receipts: RunReceipt[];
}

function emptyState(): DeskState {
  return {
    slots: DEFAULT_SLOTS.map((slot) => ({ ...slot })),
    alerts: DEFAULT_ALERTS.map((rule) => ({ ...rule })),
    groupName: "",
    bindCode: null,
    receipts: [],
  };
}

function readState(): DeskState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const data = JSON.parse(raw) as Partial<DeskState>;
    const bindCode = typeof data.bindCode === "string" && /^\d{8}$/.test(data.bindCode) ? data.bindCode : null;
    const receipts = Array.isArray(data.receipts) ? data.receipts.filter(isRunReceipt).slice(-120) : [];
    return {
      slots: sanitizeSlots(data.slots),
      alerts: sanitizeAlerts(data.alerts),
      groupName: cleanGroupName(typeof data.groupName === "string" ? data.groupName : ""),
      bindCode,
      receipts,
    };
  } catch {
    return emptyState();
  }
}

function mergeReceipts(current: RunReceipt[], extra: RunReceipt[]): RunReceipt[] {
  const seen = new Set(current.map((receipt) => receipt.id));
  const next = [...current];
  for (const receipt of extra) {
    if (seen.has(receipt.id) || !isRunReceipt(receipt)) continue;
    seen.add(receipt.id);
    next.push(receipt);
  }
  return next.slice(-120);
}

async function triggerRun(job: RunJob, mode: "auto" | "retry", retryIndex: number): Promise<RunReceipt> {
  const started = Date.now();
  try {
    const response = await fetch("/api/briefing/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: job.itemId,
        date: job.date,
        planned: job.planned,
        mode,
        everyMinutes: job.everyMinutes,
        retryIndex,
      }),
    });
    const body: unknown = await response.json();
    if (response.ok && isRunReceipt(body)) return body;
  } catch {
    // 接口没通时，本页仍按同一套空跑留下回执。
  }
  const clock = shanghaiClock();
  return executeDryRun({
    job,
    actual: clock.minute,
    elapsedMs: Date.now() - started,
    mode,
    retryIndex,
  });
}

function ClockField({
  value,
  disabled,
  label,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  label: string;
  onCommit: (time: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  return (
    <input
      type="text"
      inputMode="numeric"
      className="clock-field"
      aria-label={label}
      value={text}
      disabled={disabled}
      maxLength={5}
      placeholder="16:00"
      spellCheck={false}
      onChange={(event) => {
        const next = event.target.value.replace(/[^\d:]/g, "").slice(0, 5);
        setText(next);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(next)) onCommit(next);
      }}
      onBlur={() => {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) setText(value);
      }}
    />
  );
}

function freshCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const n = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(n % 100000000).padStart(8, "0");
}

export default function BriefingDesk({ canEdit }: { canEdit: boolean }) {
  const [state, setState] = useState<DeskState>(emptyState);
  const [clock, setClock] = useState({ date: "", minute: "00:00" });
  const [ready, setReady] = useState(false);
  const stateRef = useRef(state);
  const running = useRef(false);
  stateRef.current = state;

  useEffect(() => {
    setClock(shanghaiClock());
    setState(readState());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !canEdit) return;
    let cancel = false;
    async function tick() {
      if (cancel || running.current) return;
      const current = stateRef.current;
      const now = shanghaiClock();
      setClock(now);
      const jobs = dueJobs({
        slots: current.slots,
        alerts: current.alerts,
        receipts: current.receipts,
        date: now.date,
        minute: now.minute,
      });
      if (jobs.length === 0) return;
      running.current = true;
      try {
        const created: RunReceipt[] = [];
        for (const job of jobs) {
          if (cancel) return;
          created.push(await triggerRun(job, "auto", 1));
        }
        if (!cancel) setState((prev) => ({ ...prev, receipts: mergeReceipts(prev.receipts, created) }));
      } finally {
        running.current = false;
      }
    }
    void tick();
    const timer = window.setInterval(() => void tick(), 20000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [canEdit, ready, state.alerts, state.slots]);

  useEffect(() => {
    if (!ready || !canEdit) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [canEdit, ready, state]);

  const pending = ready
    ? dueJobs({
      slots: state.slots,
      alerts: state.alerts,
      receipts: state.receipts,
      date: clock.date,
      minute: clock.minute,
    }).length
    : 0;
  const glance = useMemo(
    () => briefingGlance({
      groupName: state.groupName,
      slots: state.slots,
      alerts: state.alerts,
      receipts: state.receipts,
      pending,
      date: clock.date,
      minute: clock.minute,
    }),
    [clock.date, clock.minute, pending, state.alerts, state.groupName, state.receipts, state.slots],
  );
  const nextRun = clock.date ? soonestNext(state.slots, state.alerts, clock.date, clock.minute) : "—";

  const qr = state.bindCode ? qrSvg(bindCodeText(state.bindCode)) : null;
  const receipts = [...state.receipts].sort((a, b) => `${b.date} ${b.actual}`.localeCompare(`${a.date} ${a.actual}`) || a.item.localeCompare(b.item, "zh-CN"));

  function patch(next: DeskState) {
    if (!canEdit) return;
    setState(next);
  }

  return (
    <div className="briefing-page">
      <p className="page-desc">开着这个页面时，到点会自动跑。预览只空跑，不会发到飞书。开关记在这台浏览器里，没有写入数据库。</p>
      {!canEdit ? <p className="page-desc">只有老板能改开关和时间。</p> : null}
      {!ready ? <p className="page-desc">正在读取这台浏览器里的开关。</p> : null}
      <section className="card briefing-glance" aria-label="今天一眼">
        <p><span>今天</span><strong>{glance.today}</strong></p>
        <p><span>失败</span><strong>{glance.failures} 次</strong></p>
        <p><span>下次</span><strong>{nextRun}</strong></p>
      </section>

      <h2 className="section-title">发到哪个群</h2>
      <section className="card">
        <p className="briefing-status">未绑定</p>
        <div className="field">
          <label htmlFor="briefing-group">群名称</label>
          <input
            id="briefing-group"
            value={state.groupName}
            disabled={!canEdit}
            maxLength={40}
            placeholder="先记下群名"
            onChange={(event) => patch({ ...state, groupName: cleanGroupName(event.target.value) })}
          />
        </div>
        {canEdit ? (
          <button type="button" className="btn" onClick={() => patch({ ...state, bindCode: freshCode() })}>
            生成绑定码
          </button>
        ) : null}
        {state.bindCode && qr ? (
          <div className="briefing-qr">
            <div dangerouslySetInnerHTML={{ __html: qr }} />
            <p>绑定码 {state.bindCode}</p>
            <p>用飞书扫这个码。现在扫了也不会进群，更不会发消息。</p>
          </div>
        ) : null}
      </section>

      <h2 className="section-title">定时与提醒</h2>
      <section className="card briefing-slots">
        {state.slots.map((slot) => (
          <div className="briefing-slot" key={slot.id}>
            <div>
              <strong>{slot.label}</strong>
              <span>{slot.kind === "month" ? "当月累计" : "当天经营"}</span>
            </div>
            <ClockField
              value={slot.time}
              disabled={!canEdit}
              label={`${slot.label}的时间`}
              onCommit={(time) => patch({
                ...state,
                slots: state.slots.map((item) => item.id === slot.id ? { ...item, time } : item),
              })}
            />
            <label className="briefing-switch">
              <input
                type="checkbox"
                checked={slot.enabled}
                disabled={!canEdit}
                onChange={(event) => patch({
                  ...state,
                  slots: state.slots.map((item) => item.id === slot.id ? { ...item, enabled: event.target.checked } : item),
                })}
              />
              <span>{slot.enabled ? "开" : "关"}</span>
            </label>
          </div>
        ))}
        {state.alerts.map((rule) => (
          <div className="briefing-alert" key={rule.id}>
            <div className="briefing-slot">
              <div>
                <strong>{rule.label}</strong>
              </div>
              <label className="briefing-switch">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={!canEdit}
                  onChange={(event) => patch({
                    ...state,
                    alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, enabled: event.target.checked } : item),
                  })}
                />
                <span>{rule.enabled ? "开" : "关"}</span>
              </label>
            </div>
            <div className="briefing-alert-fields">
              <label>
                每隔
                <input
                  type="number"
                  min={5}
                  max={120}
                  aria-label={`${rule.label}检查间隔`}
                  value={rule.everyMinutes}
                  disabled={!canEdit}
                  onChange={(event) => patch({
                    ...state,
                    alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, everyMinutes: Number(event.target.value) } : item),
                  })}
                />
                分钟
              </label>
              {rule.thresholdHours != null ? (
                <label>
                  超过
                  <input
                    type="number"
                    min={1}
                    max={72}
                    aria-label={`${rule.label}超时小时`}
                    value={rule.thresholdHours}
                    disabled={!canEdit}
                    onChange={(event) => patch({
                      ...state,
                      alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, thresholdHours: Number(event.target.value) } : item),
                    })}
                  />
                  小时
                </label>
              ) : null}
            </div>
            <p>{alertStatus(sanitizeAlerts(state.alerts).find((item) => item.id === rule.id) ?? rule)}</p>
          </div>
        ))}
      </section>

      <h2 className="section-title">运行回执</h2>
      <div className="card table-wrap">
        <table className="report">
          <thead>
            <tr>
              <th>项目</th>
              <th>计划</th>
              <th>实际</th>
              <th>结果</th>
              <th>原因</th>
              <th>耗时</th>
              <th>下次</th>
              <th> </th>
            </tr>
          </thead>
          <tbody>
            {receipts.length === 0 ? (
              <tr>
                <td colSpan={8}>还没有跑过。</td>
              </tr>
            ) : receipts.map((receipt) => (
              <tr key={receipt.id}>
                <td>{receipt.item}{receipt.mode === "retry" ? "（再跑）" : ""}</td>
                <td>{receipt.date} {receipt.planned}</td>
                <td>{receipt.actual}</td>
                <td>{receipt.ok ? "成功" : "失败"}</td>
                <td>{receipt.ok ? receipt.note : receipt.reason}</td>
                <td>{formatDuration(receipt.durationMs)}</td>
                <td>{receipt.nextAt}</td>
                <td>
                  {canEdit && !receipt.ok ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        const count = state.receipts.filter((item) => item.itemId === receipt.itemId && item.date === receipt.date && item.planned === receipt.planned && item.mode === "retry").length + 1;
                        const job: RunJob = {
                          itemId: receipt.itemId,
                          item: receipt.item,
                          date: receipt.date,
                          planned: receipt.planned,
                          kind: receipt.itemId === "ship" ? "ship" : receipt.itemId === "qc" ? "qc" : "briefing",
                          everyMinutes: state.alerts.find((alert) => alert.id === receipt.itemId)?.everyMinutes ?? null,
                        };
                        void triggerRun(job, "retry", count).then((created) => {
                          setState((prev) => ({ ...prev, receipts: mergeReceipts(prev.receipts, [created]) }));
                        });
                      }}
                    >
                      再跑一次
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
