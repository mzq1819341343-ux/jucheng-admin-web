"use client";

import { useState } from "react";
import { FALLBACK_BUSINESSES, type BusinessDef } from "@/lib/businesses";
import { runOptimistic } from "@/lib/optimistic";
import { createBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * 成员业务板块授权勾选（指令33B）：
 * - 真实模式（老板）：勾选即写 user_business_access（受 RLS 约束，仅 owner 可写）；
 *   指令76 起与全站统一走 lib/optimistic 乐观更新（先改勾选、失败回滚并标「已回滚」）；
 * - 演示模式：仅本地状态演示并标注「演示」，不落库。
 * coming_soon 板块灰显不可勾。
 */
export default function BusinessAccessToggles({
  userId,
  initialGranted,
  demo,
  businesses,
  onSaved,
}: {
  userId: string;
  initialGranted: string[];
  demo: boolean;
  /** 来自 businesses 表。空列表时退回内置板块，避免勾选区空白。 */
  businesses?: BusinessDef[];
  onSaved: (next: string[]) => void;
}) {
  const options = businesses && businesses.length > 0 ? businesses : FALLBACK_BUSINESSES;
  const [pending, setPending] = useState<string[] | null>(null);
  const granted = pending ?? initialGranted;
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onToggle(businessId: string, checked: boolean) {
    const next = checked
      ? [...granted, businessId]
      : granted.filter((g) => g !== businessId);
    if (demo || !isSupabaseConfigured()) {
      onSaved(next);
      setMsg("演示修改，仅本页有效");
      return;
    }
    setBusy(true);
    setMsg(null);
    const ok = await runOptimistic<null>({
      apply: () => setPending(next),
      rollback: () => setPending(null),
      request: async () => {
        const supabase = await createBrowserSupabase();
        const { error } = checked
          ? await supabase
              .from("user_business_access")
              .insert({ user_id: userId, business_id: businessId })
          : await supabase
              .from("user_business_access")
              .delete()
              .eq("user_id", userId)
              .eq("business_id", businessId);
        return { data: null, error };
      },
      onError: (m) => setMsg(`保存失败，已回滚：${m}`),
    });
    if (ok) {
      onSaved(next);
      setMsg("已保存");
    }
    setPending(null);
    setBusy(false);
  }

  return (
    <div>
      {options.map((b) =>
        b.status === "active" ? (
          <label key={b.id} className="access-toggle">
            <input
              type="checkbox"
              checked={granted.includes(b.id)}
              disabled={busy}
              onChange={(e) => onToggle(b.id, e.target.checked)}
            />
            {b.name}
          </label>
        ) : (
          <span key={b.id} className="access-toggle access-toggle-off">
            <input type="checkbox" disabled checked={false} readOnly aria-label={`${b.name}（未开放）`} />
            {b.name}（未开放）
          </span>
        )
      )}
      {msg ? <div className="access-msg" role="status">{msg}</div> : null}
    </div>
  );
}
