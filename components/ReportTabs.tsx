import Link from "next/link";
import { canSeeSensitive, type Role } from "@/lib/data";
import { type ReportView } from "@/lib/report-view";

export default function ReportTabs({ view, role, month, year }: { month?:string;year?:string; view: ReportView; role: Role }) {
  const items: { id: ReportView; label: string; href: string }[] = [
    { id: "report", label: "报表", href: "/business/aihuishou/reports" },
    { id: "compare", label: "多店对比", href: "/business/aihuishou/reports?view=compare" },
  ];
  if (role !== "staff") {
    items.push({ id: "costs", label: "门店成本", href: "/business/aihuishou/reports?view=costs" });
  }
  if (canSeeSensitive(role)) {
    items.push({ id: "breakdown", label: "净利构成", href: "/business/aihuishou/reports?view=breakdown" });
  }
  return (
    <div className="compare-filter report-tabs" role="navigation" aria-label="报表内容">
      {items.map((item) => {
        const active = view === item.id;
        const url = new URL(item.href,"http://localhost");
        if(month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) url.searchParams.set("month",month);
        if(year && /^\d{4}$/.test(year)) url.searchParams.set("year",year);
        return (
          <Link
            key={item.id}
            href={url.pathname+url.search}
            className={active ? "chip chip-active" : "chip"}
            aria-current={active ? "page" : undefined}
            scroll={false}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
