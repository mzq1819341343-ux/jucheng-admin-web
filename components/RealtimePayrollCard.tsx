"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import Link from "next/link";
import { useSalaryData } from "@/components/SalaryDashboardCard";
import { readPreviewMistakes, setSalaryPreview } from "@/components/SalaryPreview";
import RealtimePayrollExport from "@/components/RealtimePayrollExport";
import { money2 } from "@/lib/format";
import {
  MISTAKE_DISCARD_MESSAGE,
  mistakeLineSignature,
  mistakeLinesDirty,
  navigationLeavesSalary,
} from "@/lib/mistake-editor-dirty";
import {
  sumMistakeLineAmounts,
  validateMistakeLines,
  type MistakeLineInput,
  type SalaryMistakeDetail,
} from "@/lib/salary-mistake";
import {
  formatShanghaiDateTime,
  handFillShown,
  parseHandFillAmount,
  showAccessoriesColumn,
  shownAfterDeduction,
  type RealtimeSalaryPerson,
  type RealtimeSalaryTotals,
} from "@/lib/salary-realtime";

type Phase = "loading" | "ready" | "error";
type SalaryRole = "owner" | "partner";

const HAND_DISCARD_MESSAGE = "补贴或奖金还有未保存的修改，继续会丢掉这些内容。确定放弃？";
const BOTH_DISCARD_MESSAGE =
  "失误扣款、补贴或奖金还有未保存的修改，继续会丢掉这些内容。确定放弃？";

function exportNotice(phase: Phase, count: number): string | null {
  if (phase === "loading") return "正在读取本月人效，暂时不能导出。";
  if (phase === "error") return "草案没有读出来，暂时不能导出。";
  if (count === 0) return "暂无按人明细，没有可导出的内容。";
  return null;
}

interface EditorLine extends MistakeLineInput {
  key: string;
}

function blankLine(): EditorLine {
  return { key: crypto.randomUUID(), id: null, reason: "", amount: "", note: "" };
}

function lineFromRow(row: SalaryMistakeDetail): EditorLine {
  return {
    key: row.id,
    id: row.id,
    reason: row.reason,
    amount: row.amount.toFixed(2),
    note: row.note ?? "",
  };
}

export default function RealtimePayrollCard({
  role,
  month,
  confirmRef,
}: {
  role: SalaryRole;
  month: string;
  confirmRef: MutableRefObject<() => boolean>;
}) {
  const canEdit = role === "owner";
  const { payload, message, phase, refresh, demo } = useSalaryData();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [handDirty, setHandDirty] = useState(false);
  const dirtyRef = useRef(false);
  const handDirtyRef = useRef(false);
  const handDirtyKeys = useRef(new Set<string>());
  const acceptedLeaveRef = useRef(false);
  const lastSignatureRef = useRef("");
  const salaryHrefRef = useRef("");
  const onHandDirtyChange = useCallback((personKey: string, dirty: boolean) => {
    const keys = handDirtyKeys.current;
    if (dirty) keys.add(personKey);
    else keys.delete(personKey);
    const next = keys.size > 0;
    handDirtyRef.current = next;
    setHandDirty((current) => (current === next ? current : next));
  }, []);

  const onDirtyChange = useCallback((dirty: boolean, signature: string) => {
    if (signature !== lastSignatureRef.current) {
      lastSignatureRef.current = signature;
      acceptedLeaveRef.current = false;
    }
    if (!dirty) acceptedLeaveRef.current = false;
    dirtyRef.current = dirty;
    setEditorDirty((current) => (current === dirty ? current : dirty));
  }, []);

  function confirmDiscard(): boolean {
    if (acceptedLeaveRef.current) return true;
    const mistakeDirty = dirtyRef.current;
    const subsidyDirty = handDirtyRef.current;
    if (!mistakeDirty && !subsidyDirty) return true;
    const message =
      mistakeDirty && subsidyDirty
        ? BOTH_DISCARD_MESSAGE
        : mistakeDirty
          ? MISTAKE_DISCARD_MESSAGE
          : HAND_DISCARD_MESSAGE;
    if (!window.confirm(message)) return false;
    acceptedLeaveRef.current = true;
    return true;
  }

  useEffect(() => {
    confirmRef.current = confirmDiscard;
    return () => { confirmRef.current = () => true; };
  }, [confirmRef]);

  useEffect(() => {
    if (!editorDirty && !handDirty) return;
    salaryHrefRef.current = window.location.href;

    const unsaved = () => dirtyRef.current || handDirtyRef.current;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsaved() || acceptedLeaveRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };

    const onClick = (event: MouseEvent) => {
      if (!unsaved() || acceptedLeaveRef.current) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (!navigationLeavesSalary(anchor.href, window.location.href)) return;
      if (confirmDiscard()) return;
      event.preventDefault();
      event.stopPropagation();
    };

    const onPopState = () => {
      if (!unsaved() || acceptedLeaveRef.current) return;
      const backTo = salaryHrefRef.current;
      if (!backTo) return;
      if (!navigationLeavesSalary(window.location.href, backTo)) return;
      if (confirmDiscard()) return;
      history.pushState(null, "", backTo);
    };

    const originalPush = history.pushState.bind(history);
    const originalReplace = history.replaceState.bind(history);
    const guardHistory = (original: History["pushState"]): History["pushState"] =>
      function (this: History, data, unused, url) {
        const urlText = typeof url === "string" ? url : url instanceof URL ? url.toString() : "";
        if (urlText && navigationLeavesSalary(urlText, window.location.href) && !confirmDiscard()) return;
        return original.call(this, data, unused, url);
      };

    history.pushState = guardHistory(originalPush);
    history.replaceState = guardHistory(originalReplace);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true);
    return () => {
      history.pushState = originalPush;
      history.replaceState = originalReplace;
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
    };
  }, [editorDirty, handDirty]);

  const people = payload?.people ?? [];
  const handFill = payload ? handFillShown(payload) : false;
  const showAccessories = payload ? showAccessoriesColumn(payload) : false;
  const amountColumns: { key: keyof RealtimeSalaryTotals; label: string; className?: string }[] = [
    { key: "base", label: "底薪" },
    { key: "door", label: "上门" },
    { key: "online", label: "线上" },
    { key: "store", label: "门店" },
  ];
  if (showAccessories) amountColumns.push({ key: "accessories", label: "配件" });
  if (handFill) amountColumns.push({ key: "subsidy", label: "补贴" }, { key: "bonus", label: "奖金" });
  amountColumns.push(
    { key: "gross", label: "应发", className: "payroll-gross" },
    { key: "mistake_total", label: "失误扣款", className: "payroll-minus" },
    { key: "after_deduction", label: "扣后", className: "payroll-net" },
  );

  function amounts(item: RealtimeSalaryPerson | RealtimeSalaryTotals) {
    return amountColumns.map(({ key, label, className }) => {
      const n = key === "after_deduction" ? shownAfterDeduction(item) : item[key];
      return (
        <td key={key} data-label={label} className={className}>
          <span className={n != null && n < 0 ? "payroll-negative" : undefined}>{money2(n)}</span>
        </td>
      );
    });
  }

  function toggle(personKey: string) {
    if (openKey !== null && !confirmDiscard()) return;
    acceptedLeaveRef.current = false;
    setOpenKey((current) => current === personKey ? null : personKey);
  }

  const draftDirty = editorDirty || handDirty;
  const exportNote = message || (draftDirty ? "请先保存修改或收起并放弃修改。" : exportNotice(phase, people.length));
  return (
    <section className="payroll-ledger" aria-busy={phase === "loading"}>
      <div className="payroll-ledger-head">
        <div>
          <h2 id="salary-people" className="section-title">按人草案</h2>
          <p className="payroll-caption">
            {month} · 单位为元
            {payload?.as_of ? <> · 截至 <time dateTime={payload.as_of}>{formatShanghaiDateTime(payload.as_of)}</time></> : null}
            {demo && canEdit ? " · 试算结果刷新后重置" : null}
          </p>
        </div>
        <RealtimePayrollExport
          month={month}
          source={exportNote === null && payload ? { people: payload.people, totals: payload.totals } : null}
          notice={exportNote}
        />
      </div>
      {phase === "loading" ? <div className="skel skel-block salary-gap" aria-hidden="true" /> : null}
      {message ? (
        <div className="payroll-warning" role="alert">
          {message}
          <button className="btn btn-ghost" type="button" onClick={() => void refresh()}>重新读取</button>
        </div>
      ) : null}
      {draftDirty ? <p className="payroll-warning" role="status">金额修改后，保存才会更新合计和导出内容。</p> : null}
      {phase === "ready" && !people.length ? <p className="empty">这个月尚无工资草案，请切换月份查看。</p> : null}
      {payload && people.length ? (
        <div className="table-wrap payroll-list">
          <table className="report salary-people" aria-label={`${month} 工资草案，单位为元`}>
            <thead>
              <tr>
                <th scope="col">姓名</th>
                {amountColumns.map(col => <th scope="col" key={col.key}>{col.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {people.map((person) => {
                const open = canEdit && openKey === person.person_key;
                return (
                  <Fragment key={person.person_key}>
                    <tr className={open ? "payroll-item is-open" : "payroll-item"}>
                      <td className="payroll-name">
                        <div>
                          <Link href={`/salary/people/${encodeURIComponent(person.person_key)}?month=${encodeURIComponent(month)}`}>
                            {person.display_name}<span aria-hidden="true"> ›</span>
                          </Link>
                          {!person.in_draft ? <span className="payroll-draft">仅扣款</span> : null}
                          {canEdit ? (
                            <button
                              type="button"
                              className="btn btn-ghost salary-row-edit"
                              aria-expanded={open}
                              aria-label={`${open ? "收起" : "编辑"}${person.display_name}工资`}
                              onClick={() => toggle(person.person_key)}
                            >
                              {open ? "收起" : "编辑"}
                            </button>
                          ) : null}
                        </div>
                      </td>
                      {amounts(person)}
                    </tr>
                    {open ? (
                      <tr className="mistake-editor">
                        <td colSpan={1 + amountColumns.length}>
                          {handFill && person.in_draft ? (
                            <HandFillEditor
                              key={`${person.person_key}:${person.subsidy ?? 0}:${person.bonus ?? 0}`}
                              month={month}
                              person={person}
                              onDirty={onHandDirtyChange}
                              onSaved={refresh}
                            />
                          ) : null}
                          <MistakeEditor month={month} personName={person.person_key} onSaved={refresh} onDirtyChange={onDirtyChange} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              <tr className="total">
                <td className="payroll-name">合计</td>
                {amounts(payload.totals)}
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function formatHand(value: number | undefined): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return n.toFixed(2);
}

function sameHand(text: string, server: number | undefined): boolean {
  const parsed = parseHandFillAmount(text.trim() === "" ? "0" : text.trim());
  const target = typeof server === "number" && Number.isFinite(server) ? server : 0;
  return parsed !== null && parsed === target;
}

function HandFillEditor({
  month,
  person,
  onDirty,
  onSaved,
}: {
  month: string;
  person: RealtimeSalaryPerson;
  onDirty: (personKey: string, dirty: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { demo } = useSalaryData();
  const [subsidyText, setSubsidyText] = useState(() => formatHand(person.subsidy));
  const [bonusText, setBonusText] = useState(() => formatHand(person.bonus));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = !sameHand(subsidyText, person.subsidy) || !sameHand(bonusText, person.bonus);

  useEffect(() => {
    onDirty(person.person_key, dirty);
  }, [dirty, onDirty, person.person_key]);

  useEffect(() => {
    return () => onDirty(person.person_key, false);
  }, [onDirty, person.person_key]);

  async function onSave() {
    const subsidy = parseHandFillAmount(subsidyText.trim() === "" ? "0" : subsidyText.trim());
    const bonus = parseHandFillAmount(bonusText.trim() === "" ? "0" : bonusText.trim());
    if (subsidy === null || bonus === null) {
      setError("补贴和奖金须为不小于 0 的金额，最多两位小数");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (demo) {
        setSalaryPreview(month, person.person_key, { subsidy, bonus });
        await onSaved();
        return;
      }
      const res = await fetch("/api/salary/realtime", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          month,
          person_name: person.person_key,
          subsidy_amount: subsidy,
          bonus_amount: bonus,
        }),
      });
      if (res.status === 403) {
        setError("当前角色不能修改补贴和奖金");
        return;
      }
      if (res.status === 409) {
        setError("补贴和奖金列还没就绪，暂时不能保存");
        return;
      }
      if (!res.ok) {
        setError("保存失败，请重试");
        return;
      }
      await onSaved();
    } catch {
      setError("保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="payroll-edits">
      <div className="field">
        <label>补贴（元）
          <input
            inputMode="decimal"
            aria-label={`${person.display_name} 补贴（元）`}
            value={subsidyText}
            disabled={busy}
            onChange={(event) => {
              setSubsidyText(event.target.value);
              setError("");
            }}
          />
        </label>
      </div>
      <div className="field">
        <label>奖金（元）
          <input
            inputMode="decimal"
            aria-label={`${person.display_name} 奖金（元）`}
            value={bonusText}
            disabled={busy}
            onChange={(event) => {
              setBonusText(event.target.value);
              setError("");
            }}
          />
        </label>
      </div>
      <button
        type="button"
        className="btn"
        disabled={busy || !dirty}
        onClick={() => void onSave()}
      >
        {busy ? "保存中" : "保存补贴和奖金"}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function MistakeEditor({
  month,
  personName,
  onSaved,
  onDirtyChange,
}: {
  month: string;
  personName: string;
  onSaved: () => Promise<void>;
  onDirtyChange: (dirty: boolean, signature: string) => void;
}) {
  const { demo } = useSalaryData();
  const [lines, setLines] = useState<EditorLine[] | null>(null);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [original, setOriginal] = useState<SalaryMistakeDetail[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signature = lines ? mistakeLineSignature(lines) : "";
  const isDirty = mistakeLinesDirty(lines, baseline);

  const load = useCallback(async () => {
    setError("");
    setBaseline(null);
    if (demo) {
      const rows = readPreviewMistakes(month, personName).map(row => ({
        key: crypto.randomUUID(), id: null, reason: row.reason, note: row.note ?? "", amount: row.amount.toFixed(2),
      }));
      const next = rows.length ? rows : [blankLine()];
      setLines(next);
      setBaseline(mistakeLineSignature(next));
      return;
    }
    const res = await fetch(
      `/api/salary/mistake/details?month=${encodeURIComponent(month)}&person_name=${encodeURIComponent(personName)}`,
      { cache: "no-store" }
    );
    if (res.status === 403) {
      setLines([]);
      setError("当前角色不能查看失误事由");
      return;
    }
    if (!res.ok) {
      setLines([]);
      setError("失误明细读取失败");
      return;
    }
    const body = (await res.json()) as { rows?: SalaryMistakeDetail[] };
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const nextLines = rows.length > 0 ? rows.map(lineFromRow) : [blankLine()];
    setOriginal(rows);
    setLines(nextLines);
    setBaseline(mistakeLineSignature(nextLines));
  }, [month, personName, demo]);

  useEffect(() => {
    void load().catch(() => {
      setLines([]);
      setBaseline(null);
      setError("失误明细读取失败");
    });
  }, [load]);

  useEffect(() => {
    onDirtyChange(isDirty, signature);
  }, [isDirty, signature, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange(false, "");
  }, [onDirtyChange]);

  async function onSave() {
    if (!lines) return;
    const validated = validateMistakeLines(lines);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (demo) {
        setSalaryPreview(month, personName, { mistakes: validated.lines });
        await onSaved();
        await load();
        return;
      }
      const keptIds = new Set(
        validated.lines.flatMap((line) => (line.id ? [line.id] : []))
      );
      for (const row of original) {
        if (keptIds.has(row.id)) continue;
        const res = await fetch(`/api/salary/mistake/${row.id}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) throw new Error("delete");
      }
      for (const line of validated.lines) {
        if (line.id === null) {
          const res = await fetch("/api/salary/mistake", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              month,
              person_name: personName,
              reason: line.reason,
              amount: line.amount,
              note: line.note,
            }),
          });
          if (!res.ok) throw new Error("post");
          continue;
        }
        const prev = original.find((row) => row.id === line.id);
        if (!prev) throw new Error("missing");
        if (prev.reason === line.reason && prev.amount === line.amount && (prev.note ?? null) === line.note) {
          continue;
        }
        const res = await fetch(`/api/salary/mistake/${line.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: line.reason,
            amount: line.amount,
            note: line.note,
          }),
        });
        if (!res.ok) throw new Error("patch");
      }
      await onSaved();
      const saved = mistakeLineSignature(lines);
      setBaseline(saved);
      onDirtyChange(false, saved);
      await load();
    } catch {
      try {
        await Promise.all([load(), onSaved()]);
        setError("扣款未全部保存，请核对最新明细后再试。");
      } catch {
        setBaseline(null);
        setError("无法确认扣款保存结果，请重新读取草案。");
      }
    } finally {
      setBusy(false);
    }
  }

  const live = lines ? sumMistakeLineAmounts(lines) : 0;

  return (
    <div className="mistake-editor-panel">
      <p className="salary-meta">失误扣款合计 {money2(live)} 元</p>
      {lines === null ? <div className="skel skel-block" aria-hidden="true" /> : null}
      {lines && baseline !== null ? (
        <>
          <div className="mistake-lines">
            {lines.map((line, index) => (
              <div className="mistake-line" key={line.key}>
                <div className="field">
                  <label htmlFor={`mistake-reason-${line.key}`}>事由</label>
                  <input
                    id={`mistake-reason-${line.key}`}
                    value={line.reason}
                    disabled={busy}
                    onChange={(event) => {
                      const reason = event.target.value;
                      setLines((current) =>
                        current?.map((item) => (item.key === line.key ? { ...item, reason } : item)) ?? current
                      );
                    }}
                  />
                </div>
                <div className="field mistake-amount">
                  <label htmlFor={`mistake-amount-${line.key}`}>金额（元）</label>
                  <input
                    id={`mistake-amount-${line.key}`}
                    inputMode="decimal"
                    value={line.amount}
                    disabled={busy}
                    onChange={(event) => {
                      const amount = event.target.value;
                      setLines((current) =>
                        current?.map((item) => (item.key === line.key ? { ...item, amount } : item)) ?? current
                      );
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`mistake-note-${line.key}`}>备注（可选）</label>
                  <input
                    id={`mistake-note-${line.key}`}
                    value={line.note}
                    disabled={busy}
                    onChange={(event) => {
                      const note = event.target.value;
                      setLines((current) =>
                        current?.map((item) => (item.key === line.key ? { ...item, note } : item)) ?? current
                      );
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setLines((current) => current?.filter((item) => item.key !== line.key) ?? current);
                  }}
                >
                  删除第 {index + 1} 行
                </button>
              </div>
            ))}
          </div>
          <div className="form-row salary-gap">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setLines((current) => [...(current ?? []), blankLine()])}
            >
              添加一行
            </button>
            <button type="button" className="btn" disabled={busy || !isDirty || baseline === null} onClick={() => void onSave()}>
              {busy ? "保存中" : "保存扣款"}
            </button>
          </div>
        </>
      ) : null}
      {error ? (
        <p className="empty salary-gap" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
