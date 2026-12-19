"use client";

import { useState } from "react";
import type { Role } from "@/lib/data";
import { createBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase/config";

const ROLES: Role[] = ["owner", "partner", "staff"];
const ROLE_LABEL: Record<Role, string> = {
  owner: "老板",
  partner: "合伙人",
  staff: "店员",
};

/**
 * 老板改已有成员的角色。写 profiles.role，受 RLS 约束。
 * 不改自己的角色，避免把当前老板账号降权后无法再改回来。
 * 演示模式只改本页显示，不落库。
 */
export default function MemberRoleSelect({
  userId,
  role,
  demo,
  self,
  onSaved,
}: {
  userId: string;
  role: Role;
  demo: boolean;
  self: boolean;
  onSaved: (next: Role) => void;
}) {
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const current = pendingRole ?? role;
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function note(text: string) {
    setMsg(text);
    window.setTimeout(() => setMsg(null), 3000);
  }

  async function onChange(next: Role) {
    if (next === current || self || busy) return;
    if (!window.confirm(`确定把角色改为${ROLE_LABEL[next]}？`)) return;
    if (demo || !isSupabaseConfigured()) {
      onSaved(next);
      note("演示：只在本页显示，未保存");
      return;
    }
    setPendingRole(next);
    setBusy(true);
    setMsg(null);
    try {
      const supabase = await createBrowserSupabase();
      const { data, error } = await supabase.from("profiles").update({ role: next }).eq("id", userId).select("id");
      if (error || !data?.length) {
        note("角色未保存，请核对权限后重试");
      } else {
        onSaved(next);
        note("角色已保存");
      }
    } catch {
      note("保存失败，请检查网络后重试");
    } finally {
      setPendingRole(null);
      setBusy(false);
    }
  }

  if (self) {
    return <span>{ROLE_LABEL[current]}（当前账号）</span>;
  }

  return (
    <div>
      <select
        id={`role-${userId}`}
        aria-label="角色"
        value={current}
        disabled={busy}
        onChange={(event) => void onChange(event.target.value as Role)}
      >
        {ROLES.map((item) => (
          <option key={item} value={item}>
            {ROLE_LABEL[item]}
          </option>
        ))}
      </select>
      {msg ? <div className="access-msg" role="status">{msg}</div> : null}
    </div>
  );
}
