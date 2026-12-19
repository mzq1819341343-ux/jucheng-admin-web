"use client";

import { useState } from "react";
import type { Profile, Role } from "@/lib/data";
import type { BusinessDef } from "@/lib/businesses";
import type { MemberInvite } from "@/lib/invites";
import { STORE_LABEL } from "@/lib/stores";
import BusinessAccessToggles from "./BusinessAccessToggles";
import MemberRoleSelect from "./MemberRoleSelect";
import MemberInvites from "./MemberInvites";

type Props = {
  members: Profile[];
  grants: Record<string, string[]>;
  businesses: BusinessDef[];
  userId: string | null;
  demo: boolean;
  invites: MemberInvite[];
  tableReady: boolean;
};

function scopeLabel(scope: string) {
  if (scope === "all") return "全部门店";
  if (scope === "wanda" || scope === "friendship") return STORE_LABEL[scope];
  return scope || "未指定";
}

export default function MemberDirectory({ members, grants, businesses, userId, demo, invites, tableReady }: Props) {
  const [query, setQuery] = useState("");
  const [changedRoles, setChangedRoles] = useState<Record<string, Role>>({});
  const [changedGrants, setChangedGrants] = useState<Record<string, string[]>>({});
  function setRole(id: string, role: Role) {
    setChangedRoles(previous => ({ ...previous, [id]: role }));
  }
  function setAccess(id: string, next: string[]) {
    setChangedGrants(previous => ({ ...previous, [id]: next }));
  }
  const search = query.trim().toLowerCase();
  const found = members.filter(m => [m.display_name, scopeLabel(m.store_scope)].join(" ").toLowerCase().includes(search));
  return (
    <>
      {members.length > 0 && (
        <section className="ops-panel ops-directory">
          <div className="ops-heading">
            <label className="ops-search">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="搜索成员" placeholder="搜索姓名、邮箱、门店" />
            </label>
            <span className="ops-note">{demo ? "演示修改仅在当前页面有效" : "勾选业务后自动保存"}</span>
          </div>
          {!found.length ? <div className="ops-empty">未找到成员。<button className="ops-text-action" type="button" onClick={() => setQuery("")}>清除搜索</button></div> : (
            <table className="ops-table ops-members">
              <thead><tr><th>成员</th><th>角色</th><th>门店范围</th><th>业务授权</th></tr></thead>
              <tbody>
                {found.map(m => {
                  const role = changedRoles[m.id] ?? m.role;
                  const access = changedGrants[m.id] ?? grants[m.id] ?? [];
                  return (
                    <tr key={m.id}>
                      <td data-label="成员">
                        <div className="ops-identity">
                          <span aria-hidden="true">{m.display_name?.replace(/^示例/, "").slice(0, 1).toUpperCase() || "人"}</span>
                          {m.display_name || "未命名成员"}
                        </div>
                      </td>
                      <td data-label="角色">
                        <MemberRoleSelect userId={m.id} role={role} demo={demo} self={m.id === userId} onSaved={next => setRole(m.id, next)} />
                      </td>
                      <td data-label="门店范围">{scopeLabel(m.store_scope)}</td>
                      <td data-label="业务授权">
                        {role === "owner" ? <span className="ops-badge">全部业务</span> : (
                          <BusinessAccessToggles userId={m.id} initialGranted={access} demo={demo} businesses={businesses} onSaved={next => setAccess(m.id, next)} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      <h2 id="invite-list" className="section-title">待邀请名单</h2>
      <MemberInvites
        initialInvites={invites}
        members={members.filter(m => m.id !== userId).map(({ id, display_name }) => ({ id, display_name }))}
        demo={demo}
        tableReady={tableReady}
        userId={userId}
        businesses={businesses}
        onAligned={(id, invite) => {
          setRole(id, invite.intended_role);
          setAccess(id, [...new Set([...(changedGrants[id] ?? grants[id] ?? []), ...invite.intended_businesses])]);
        }}
      />
    </>
  );
}
