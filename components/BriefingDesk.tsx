"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type AlertRule,
  type BriefingSlot,
  alertStatus,
  briefingGlance,
  sanitizeAlerts,
  shanghaiClock,
} from "@/lib/briefing";
import {
  formatDuration,
  isRunReceipt,
  soonestNext,
  type RunJob,
  type RunReceipt,
} from "@/lib/briefing-run";

interface DeskState {
  slots: BriefingSlot[];
  alerts: AlertRule[];
  groupName: string;
  receipts: RunReceipt[];
  lastTick: string | null;
  persisted: boolean;
  persistReason: string;
  bound: boolean;
  bindReason: string;
  sendReason: string;
}

function resultText(receipt: RunReceipt): string {
  if (receipt.delivered) return "已发送";
  if (!receipt.looked) return "失败";
  if (receipt.ok) return "已查完";
  return "没有发送";
}

export default function BriefingDesk({ canEdit }: { canEdit: boolean }) {
  const [state, setState] = useState<DeskState | null>(null);
  const [clock, setClock] = useState({ date: "", minute: "00:00" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/briefing/state", { cache: "no-store" });
      const body: unknown = await response.json();
      if (!response.ok || !body || typeof body !== "object") {
        setError("后台暂时没有回应，没有用这台浏览器里的旧记录冒充。");
        return;
      }
      const row = body as Partial<DeskState>;
      if (!Array.isArray(row.slots) || !Array.isArray(row.alerts)) {
        setError("后台没有把开关读出来。");
        return;
      }
      setState({
        slots: row.slots,
        alerts: sanitizeAlerts(row.alerts),
        groupName: typeof row.groupName === "string" ? row.groupName : "",
        receipts: Array.isArray(row.receipts) ? row.receipts.filter(isRunReceipt) : [],
        lastTick: typeof row.lastTick === "string" ? row.lastTick : null,
        persisted: row.persisted === true,
        persistReason: typeof row.persistReason === "string" ? row.persistReason : "",
        bound: row.bound === true,
        bindReason: typeof row.bindReason === "string" ? row.bindReason : "",
        sendReason: typeof row.sendReason === "string" ? row.sendReason : "",
      });
      setError("");
    } catch {
      setError("后台暂时没有回应，没有用这台浏览器里的旧记录冒充。");
    }
  }, []);

  useEffect(() => {
    setClock(shanghaiClock());
    void load();
    const timer = window.setInterval(() => {
      setClock(shanghaiClock());
      void load();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function save(next: Pick<DeskState, "slots" | "alerts" | "groupName">) {
    if (!canEdit) return;
    setState((prev) => prev ? { ...prev, ...next } : prev);
    const response = await fetch("/api/briefing/state", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    });
    if (!response.ok) setError("开关没有存住。");
    else await load();
  }

  async function runNow() {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/briefing/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: "all", mode: "manual" }),
      });
      if (!response.ok) setError("这次没有跑成。");
      await load();
    } catch {
      setError("这次没有跑成。");
    } finally {
      setBusy(false);
    }
  }

  async function retry(receipt: RunReceipt) {
    if (!canEdit || !state || busy) return;
    setBusy(true);
    const count = state.receipts.filter((item) => item.itemId === receipt.itemId && item.date === receipt.date && item.planned === receipt.planned && item.mode === "retry").length + 1;
    const job: RunJob = {
      itemId: receipt.itemId,
      item: receipt.item,
      date: receipt.date,
      planned: receipt.planned,
      kind: receipt.itemId === "ship" ? "ship" : receipt.itemId === "qc" ? "qc" : "briefing",
      everyMinutes: state.alerts.find((alert) => alert.id === receipt.itemId)?.everyMinutes ?? null,
      thresholdHours: state.alerts.find((alert) => alert.id === receipt.itemId)?.thresholdHours ?? null,
    };
    try {
      await fetch("/api/briefing/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...job, mode: "retry", retryIndex: count }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const pending = 0;
  const glance = useMemo(() => {
    if (!state || !clock.date) return null;
    return briefingGlance({
      groupName: state.groupName,
      slots: state.slots,
      alerts: state.alerts,
      receipts: state.receipts,
      pending,
      date: clock.date,
      minute: clock.minute,
    });
  }, [clock.date, clock.minute, state]);
  const nextRun = state && clock.date ? soonestNext(state.slots, state.alerts, clock.date, clock.minute) : "—";
  const receipts = state
    ? [...state.receipts].sort((a, b) => `${b.date} ${b.actual}`.localeCompare(`${a.date} ${a.actual}`) || b.id.localeCompare(a.id))
    : [];
  const latest = receipts.find((receipt) => receipt.body.trim());

  return (
    <div className="briefing-page">
      <p className="page-desc">到点由后台自己跑，这个页面关着也会跑。发送保持关闭，还没有指定群，所以不会发到飞书。</p>
      {state && !state.persisted ? <p className="page-desc">{state.persistReason}</p> : null}
      {state?.sendReason ? <p className="page-desc">{state.sendReason}</p> : null}
      {!canEdit ? <p className="page-desc">只有老板能改开关和时间。</p> : null}
      {error ? <p className="page-desc">{error}</p> : null}
      <section className="card briefing-glance" aria-label="今天一眼">
        <p><span>今天</span><strong>{glance?.today ?? "—"}</strong></p>
        <p><span>失败</span><strong>{glance?.failures ?? 0} 次</strong></p>
        <p><span>下次</span><strong>{nextRun}</strong></p>
        <p><span>后台</span><strong>{state?.lastTick ? `最近检查 ${state.lastTick}` : "还没检查"}</strong></p>
      </section>

      <h2 className="section-title">发到哪个群</h2>
      <section className="card">
        <p className="briefing-status">{state?.bound ? "已绑定" : "未绑定"}</p>
        <p className="page-desc">{state?.bindReason}</p>
        <div className="field">
          <label htmlFor="briefing-group">群名称</label>
          <input
            id="briefing-group"
            value={state?.groupName ?? ""}
            disabled={!canEdit || !state}
            maxLength={40}
            placeholder="记下群名，还不等于已经绑上"
            onChange={(event) => {
              const value = event.target.value;
              setState((prev) => prev ? { ...prev, groupName: value } : prev);
            }}
            onBlur={(event) => {
              if (!state) return;
              void save({ slots: state.slots, alerts: state.alerts, groupName: event.target.value });
            }}
          />
        </div>
        {canEdit ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              void fetch("/api/briefing/bind", { method: "POST" }).then(() => load());
            }}
          >
            检查能否绑定
          </button>
        ) : null}
      </section>

      <h2 className="section-title">定时与提醒</h2>
      <section className="card briefing-slots">
        {state?.slots.map((slot) => (
          <div className="briefing-slot" key={slot.id}>
            <div>
              <strong>{slot.label}</strong>
              <span>{slot.kind === "month" ? "当月累计" : "当天经营"}</span>
            </div>
            <ClockField
              value={slot.time}
              disabled={!canEdit}
              label={`${slot.label}的时间`}
              onCommit={(time) => {
                if (!state) return;
                void save({
                  ...state,
                  slots: state.slots.map((item) => item.id === slot.id ? { ...item, time } : item),
                });
              }}
            />
            <label className="briefing-switch">
              <input
                type="checkbox"
                checked={slot.enabled}
                disabled={!canEdit}
                onChange={(event) => {
                  if (!state) return;
                  void save({
                    ...state,
                    slots: state.slots.map((item) => item.id === slot.id ? { ...item, enabled: event.target.checked } : item),
                  });
                }}
              />
              <span>{slot.enabled ? "开" : "关"}</span>
            </label>
          </div>
        ))}
        {state?.alerts.map((rule) => (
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
                  onChange={(event) => {
                    if (!state) return;
                    void save({
                      ...state,
                      alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, enabled: event.target.checked } : item),
                    });
                  }}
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
                  onChange={(event) => {
                    if (!state) return;
                    void save({
                      ...state,
                      alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, everyMinutes: Number(event.target.value) } : item),
                    });
                  }}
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
                    onChange={(event) => {
                      if (!state) return;
                      void save({
                        ...state,
                        alerts: state.alerts.map((item) => item.id === rule.id ? { ...item, thresholdHours: Number(event.target.value) } : item),
                      });
                    }}
                  />
                  小时
                </label>
              ) : null}
            </div>
            <p>{alertStatus(rule)}</p>
          </div>
        ))}
        {canEdit ? (
          <button type="button" className="btn" disabled={busy || !state} onClick={() => void runNow()}>
            {busy ? "正在跑" : "现在跑一次"}
          </button>
        ) : null}
      </section>

      {latest ? (
        <>
          <h2 className="section-title">这次整理出来的内容</h2>
          <section className="card">
            <pre className="briefing-copy">{latest.body}</pre>
          </section>
        </>
      ) : null}

      <h2 className="section-title">运行回执</h2>
      <div className="card table-wrap">
        <table className="report">
          <thead>
            <tr>
              <th>项目</th>
              <th>计划</th>
              <th>实际</th>
              <th>结果</th>
              <th>说明</th>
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
                <td>{receipt.item}{receipt.mode === "retry" ? "（再跑）" : receipt.mode === "manual" ? "（手动）" : ""}</td>
                <td>{receipt.date} {receipt.planned}</td>
                <td>{receipt.actual}</td>
                <td>{resultText(receipt)}</td>
                <td>{receipt.reason ? `${receipt.reason} ${receipt.note}` : receipt.note}</td>
                <td>{formatDuration(receipt.durationMs)}</td>
                <td>{receipt.nextAt}</td>
                <td>
                  {canEdit && !receipt.ok ? (
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void retry(receipt)}>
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
