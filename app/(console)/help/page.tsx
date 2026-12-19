import HelpTopics from "@/components/HelpTopics";
import HelpRoleName from "@/components/HelpRoleName";

export default function HelpPage() {
  return (
    <main className="container ops-page help-page">
      <div className="ops-heading">
        <h1 className="page-title">操作手册</h1>
        <span className="ops-badge">当前角色 · <HelpRoleName /></span>
      </div>
      <HelpTopics />
    </main>
  );
}
