import { canSeeSensitive, type Role } from "@/lib/data";

export type ReportView = "report" | "compare" | "costs" | "breakdown";

export function resolveReportView(value: string | undefined, role: Role): ReportView {
  if (value === "compare") return "compare";
  if (value === "costs" && role !== "staff") return "costs";
  if (value === "breakdown" && canSeeSensitive(role)) return "breakdown";
  return "report";
}
