import Link from "next/link";
import { canSeeSensitive, type Role } from "@/lib/data";

export type ReportView = "report" | "compare" | "costs" | "breakdown";

export function resolveReportView(value: string | undefined, role: Role): ReportView {
  if (value === "compare") return "compare";
  if (value === "costs" && role !== "staff") return "costs";
  if (value === "breakdown" && canSeeSensitive(role)) return "breakdown";
  return "report";
}

export default function ReportTabs({ view, role }: { view: ReportView; role: Role }) {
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
      {items.map((item) => (
        <Link
          key={item.id}
          href={item.href}
          className={`chip${view === item.id ? " chip-active" : ""}`}
          aria-current={view === item.id ? "page" : undefined}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
