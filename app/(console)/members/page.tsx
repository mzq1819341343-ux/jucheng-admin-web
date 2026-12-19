import MemberDirectory from "@/components/MemberDirectory";
import { getCurrentUser, getAllMembers, getMemberInvites, getMyBusinesses, ROLE_LABEL, type Profile } from "@/lib/data";

export const dynamic = "force-dynamic";

const ROLE_DOCS = {
  owner: "维护成员权限、工资和成本，查看全部业务与明细。",
  partner: "可查看授权业务的经营数据、门店成本、个人工资草案和已发布工资汇总，不能改工资或查看个人报销明细。",
  staff: "查看授权业务和门店的经营数据，管理自己的报销，查看本人已发布的工资。",
} as const;

/** 演示模式下的示例成员（仅演示勾选交互，不落库） */
const DEMO_MEMBERS: Profile[] = [
  { id: "demo-partner", role: "partner", display_name: "示例合伙人", store_scope: "all" },
  { id: "demo-staff", role: "staff", display_name: "示例店员", store_scope: "all" },
  { id: "demo-new-staff", role: "staff", display_name: "sample-a@example.com", store_scope: "all" },
];
const DEMO_GRANTS: Record<string, string[]> = {
  "demo-partner": ["aihuishou"],
  "demo-staff": [],
  "demo-new-staff": [],
};

export default async function MembersPage() {
  const user = await getCurrentUser();
  const isOwner = user.role === "owner";
  // 指令133 A2 瀑布：成员与待邀请两路独立（仅依赖 user），由串行改并行一层；
  // Nav 的板块查询同批预热请求级缓存。非老板分支仍以空结果占位、不发查询。
  const [membersRes, invitesRes, businessRes] = await Promise.all([
    isOwner
      ? getAllMembers()
      : Promise.resolve({ members: [] as Profile[], accessByUser: {} as Record<string, string[]>, fromDb: false }),
    isOwner ? getMemberInvites(user) : Promise.resolve({ invites: [], tableReady: true }),
    getMyBusinesses(user),
  ]);
  const businesses = businessRes.businesses;
  const { members, accessByUser, fromDb } = membersRes;
  const showDemoMembers = isOwner && user.demo && members.length === 0;
  // 指令59 A6：待邀请名单仅老板拉取与渲染（合伙人/店员整节不渲染）。
  const { invites, tableReady } = invitesRes;
  const entries = showDemoMembers ? DEMO_MEMBERS : members;
  const grants = showDemoMembers ? DEMO_GRANTS : accessByUser;

  return (
    <main className="container ops-page members-page">
      <div className="ops-heading">
        <h1 className="page-title">成员与权限</h1>
        <span className="ops-badge">当前角色 · {ROLE_LABEL[user.role]}</span>
      </div>
      <section aria-label="角色说明" className="ops-roles">
        {(["owner", "partner", "staff"] as const).map(role => (
          <div key={role} className={`ops-panel${role === user.role ? " is-current" : ""}`}>
            <h2>{ROLE_LABEL[role]}</h2>
            <p className="ops-note">{ROLE_DOCS[role]}</p>
          </div>
        ))}
      </section>
      {isOwner ? (
        <>
          <div className="ops-heading ops-section">
            <h2 className="section-title">成员列表与业务授权 <small>{entries.length} 人</small></h2>
            {tableReady && <a className="ops-text-action" href="#invite-list">登记邀请意向 ↓</a>}
          </div>
          {!entries.length && (
            <div className="ops-panel ops-empty">
              {fromDb ? "暂无成员，注册完成后即可在这里分配角色。" : "暂未读到成员名单。"}
            </div>
          )}
          <MemberDirectory
            members={entries.map(({id, display_name, role, store_scope}) => ({ id, display_name, role, store_scope }))}
            grants={grants}
            businesses={businesses}
            userId={user.id}
            demo={user.demo}
            invites={invites}
            tableReady={tableReady}
          />
        </>
      ) : (
        <p className="ops-note ops-section">需要调整门店或业务范围时，请联系老板核对账号授权。</p>
      )}
    </main>
  );
}
