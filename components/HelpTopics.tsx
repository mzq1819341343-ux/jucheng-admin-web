"use client";

import Link from "next/link";
import { useState } from "react";
import { useConsoleNavChrome, type ConsoleRole } from "./ConsoleSession";

type Topic = {
  category: string;
  title: string;
  steps: string[];
  href: string;
  link: string;
  roles?: ConsoleRole[];
};
const reports = "/business/aihuishou/reports";
const financial: ConsoleRole[] = ["owner", "partner"];

const topics: Topic[] = [
  {
    category: "经营", title: "从经营概览查到门店表现", href: "/", link: "打开经营概览",
    steps: [
      "先确认月份和门店，再看单量、分润和达成率。",
      "点目标、配件或网单查看明细。遇到空值，先核对当月是否有记录。",
      "在手机上打开导航菜单，可以切换到其他页面。"
    ]
  },
  {
    category: "经营", title: "比较多家店的表现", href: reports + "?view=compare", link: "打开多店对比",
    steps: ["选同一年、同一月，对照各店的单量和分润。", "某家店没有出现时，先确认该月是否有数据，以及账号能查看的门店范围。"]
  },
  {
    category: "经营", title: "设定目标和复盘", roles: ["owner"], href: "/", link: "打开经营概览",
    steps: ["打开「目标达成」，按人、按店、按月填写回收和配件目标。配件目标按销售额填写。", "门店回收目标取同店在职人员目标合计。缺少实际业绩时，达成率留空。", "报表里的目标复盘使用「全站月目标」，与员工目标分别维护。"]
  },
  {
    category: "经营", title: "检查经营通报的回执", roles: financial, href: "/business/aihuishou/briefing", link: "查看经营通报",
    steps: ["对照计划时间、实际时间和说明，确认这次通报运行到了哪一步。", "当前版本仅在页面打开时模拟运行，开关保存在当前浏览器，不会发送到飞书。"]
  },
  {
    category: "薪资与成本", title: "核对工资和提成", roles: ["owner"], href: "/salary", link: "打开工资管理",
    steps: ["先检查工资规则的生效月。生效月之前使用旧规则，从生效月起使用新规则。", "按员工和月份核对底薪、门店、线上、上门与配件提成以及扣款。实时草案仅供核对。", "录入或导入月度工资后核对差额，再发布给对应员工。"]
  },
  {
    category: "薪资与成本", title: "查看门店工资汇总", roles: ["partner"], href: "/salary", link: "查看薪资汇总",
    steps: ["选择月份，核对已发布工资的人数及合计。", "可逐人核对实时工资草案。已发布工资只显示月度汇总，工资由老板编辑和发布。"]
  },
  {
    category: "薪资与成本", title: "查询我的工资与提成", roles: ["staff"], href: "/salary", link: "打开我的薪酬",
    steps: ["选择已发布的月份，核对自己的底薪、提成、扣款和实发金额。", "看不到某个月时，请老板核对发放月份和账号关联。"]
  },
  {
    category: "薪资与成本", title: "核对门店成本和电费", roles: financial, href: reports + "?view=costs", link: "查看门店成本",
    steps: ["核对合同中的租金和服务费。保证金只在合同台账登记，不计入月度成本。", "老板按门店、月份录入实际电费。未录入的月份不会估算，重复提交同店同月电费会更新原记录。"]
  },
  {
    category: "薪资与成本", title: "追查净利变化", roles: financial, href: reports + "?view=breakdown", link: "打开净利构成",
    steps: ["选定月份，逐项核对分润、工资、门店成本和报销。", "先检查成本是否齐全。分润利润率和营收利润率使用不同的分母，比较时请选同一个指标。"]
  },
  {
    category: "报销", title: "登记费用和核对付款", roles: ["owner", "staff"], href: "/expenses", link: "打开报销",
    steps: ["点「新建报销」，填写发生日期、事由、金额和归属。店员只看自己创建的单据。", "收到付款后点「标为已报销」。未报销超过 14 天会提示超期。状态只记录付款进度，费用按发生日计算。", "按月份、状态或关键词筛选后，可导出当前结果。"]
  },
  {
    category: "报销", title: "查看公司报销汇总", roles: ["partner"], href: "/expenses", link: "查看报销汇总",
    steps: ["按月核对已报销和未报销金额，二者合计为当月已发生费用。", "可导出月度汇总，表内不含个人单据和报销人信息。"]
  },
  {
    category: "账号与数据", title: "邀请成员和授权", roles: ["owner"], href: "/members", link: "管理成员",
    steps: ["先在待邀请名单登记邮箱、角色和业务范围。登记不会发送邮件。", "在账号后台发送邀请。对方完成注册后，在名单检查邮箱并点「一键对齐」。", "核对角色和已有的业务授权，取消不需要的权限。"]
  },
  {
    category: "账号与数据", title: "数据没有更新怎么办", href: "/status", link: "查看数据状态",
    steps: ["比较最近汇总月份和正在查看的月份。演示数据不会自动同步。", "如需要重新登录，请老板在业务后台完成认证。保存失败时，核对网络并重新打开页面检查结果。"]
  },
  {
    category: "账号与数据", title: "登录、密码和访问范围", href: "/members", link: "查看角色说明",
    steps: ["首次登录请打开邀请邮件，按提示设置密码。链接失效或忘记密码时，请联系老板重新办理。", "看不到业务入口时，请老板核对账号的角色、门店和业务授权。"]
  }
];

export default function HelpTopics() {
  const account = useConsoleNavChrome();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("全部");
  const available = topics.filter((topic) =>
    (!topic.roles || (account && topic.roles.includes(account.role))) &&
    (!topic.href.startsWith("/business/") || account?.grantedIds.includes("aihuishou"))
  );
  const categories = ["全部", ...new Set(available.map(topic => topic.category))];
  const current = categories.includes(category) ? category : "全部";
  const visible = available.filter(topic =>
    (current === "全部" || topic.category === current) &&
    [topic.category, topic.title, ...topic.steps, topic.link].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  );
  return (
    <>
      <div className="ops-topics-filter">
        <label className="ops-search">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="搜索操作手册" placeholder="搜索操作，例如工资、报销、登录" />
        </label>
        <div className="ops-chips" role="group" aria-label="手册分类">
          {categories.map(c => <button type="button" key={c} aria-pressed={c === current} onClick={() => setCategory(c)}>{c}</button>)}
        </div>
      </div>
      <div className="ops-topics">
        {visible.map(topic => (
          <article key={topic.title} className="ops-panel ops-topic">
            <span className="ops-badge">{topic.category}</span>
            <h2>{topic.title}</h2>
            <ol>{topic.steps.map(step => <li key={step}>{step}</li>)}</ol>
            <Link className="ops-text-action" href={topic.href}>{topic.link}<span aria-hidden="true">→</span></Link>
          </article>
        ))}
        {!visible.length && <div className="ops-panel ops-empty" role="status">没有匹配的操作。<button type="button" className="ops-text-action" onClick={() => { setCategory("全部"); setQuery(""); }}>清除筛选</button></div>}
      </div>
    </>
  );
}
