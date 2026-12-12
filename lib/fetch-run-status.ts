/**
 * 数据状态页读 salary_fetch_runs 的最近几行，并判断抓取登录是否要重新认证。
 * 只读。不改表、不改约束、不写下发任务。
 */
import { formatBeijingMinute } from "./daily-person-store-sales";
import { isFetchRunsUnavailable } from "./fetch-jobs-api";

const TABLE = "salary_fetch_runs";
const REST_PATH = `/rest/v1/${TABLE}`;
const SELECT_WITH_LOGIN =
  "job_id,month,scope,status,created_at,updated_at,finished_at,old_machine,accessories,login";
const SELECT_PLAIN =
  "job_id,month,scope,status,created_at,updated_at,finished_at,old_machine,accessories";
const REAUTH =
  /need_user_login|重新登录|未登录|会话过期|会话失效|login required|unauthorized|re-?auth|认证失败|请登录/i;

export interface FetchRunView {
  needsReauth: boolean;
  latestMonth: string | null;
  latestStatus: string | null;
  latestAt: string | null;
  detail: string | null;
  count: number;
}

type Transport = (
  method: "GET",
  url: string,
  headers: Record<string, string>,
) => Promise<{ status: number; raw: string }>;

export function buildFetchRunsUrl(baseUrl: string, select: string): string {
  let origin: URL;
  try {
    origin = new URL(baseUrl.trim());
  } catch {
    throw new Error("SUPABASE_URL 须为 https 的项目根地址");
  }
  if (origin.protocol !== "https:" || origin.username || origin.password) {
    throw new Error("SUPABASE_URL 须为 https 的项目根地址");
  }
  const params = new URLSearchParams();
  params.set("select", select);
  params.set("order", "created_at.desc");
  params.set("limit", "8");
  const url = `${origin.origin}${REST_PATH}?${params.toString()}`;
  const parsed = new URL(url);
  if (parsed.pathname !== REST_PATH || parsed.searchParams.get("select") !== select) {
    throw new Error(`只允许访问表 ${TABLE}`);
  }
  return url;
}

function legText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const row = value as Record<string, unknown>;
  return [row.error, row.message, row.status].filter((part) => typeof part === "string").join(" ");
}

export function rowNeedsReauth(row: Record<string, unknown>): boolean {
  const blob = [row.status, legText(row.old_machine), legText(row.accessories)].filter((part) => typeof part === "string").join(" ");
  if (REAUTH.test(blob)) return true;
  if (row.login === true && (row.status === "failed" || row.status === "queued")) return true;
  return false;
}

/** 最近一次成功抓取早于 48 小时时，返回停摆天数。还新鲜或时间读不懂时返回 null。 */
export function stalenessDays(value: string | null, now: Date = new Date()): number | null {
  if (!value) return null;
  const date = timestampToDate(value);
  if (!date) return null;
  const age = now.getTime() - date.getTime();
  if (age <= 48 * 60 * 60 * 1000) return null;
  return Math.max(1, Math.floor(age / (24 * 60 * 60 * 1000)));
}

function timestampToDate(value: string): Date | null {
  let iso = value.trim();
  if (iso === "") return null;
  if (!iso.includes("T")) iso = iso.replace(" ", "T");
  iso = iso.replace(/(\.\d{3})\d+/, "$1");
  iso = iso.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  iso = iso.replace(/([+-]\d{2})$/, "$1:00");
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(iso)) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function asText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text;
}

export function interpretFetchRuns(rows: unknown[], logsNeedLogin: boolean): FetchRunView {
  const records = rows.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
  const latest = records[0];
  const at = latest ? asText(latest.finished_at) ?? asText(latest.updated_at) ?? asText(latest.created_at) : null;
  const detail = latest ? asText(legText(latest.old_machine)) ?? asText(legText(latest.accessories)) : null;
  let seenSuccess = false;
  let needsReauth = logsNeedLogin;
  if (!needsReauth) {
    for (const row of records) {
      if (!seenSuccess && rowNeedsReauth(row)) {
        needsReauth = true;
        break;
      }
      if (row.status === "success") seenSuccess = true;
    }
  }
  return {
    needsReauth,
    latestMonth: latest ? asText(latest.month) : null,
    latestStatus: latest ? asText(latest.status) : null,
    latestAt: formatBeijingMinute(at) ?? null,
    detail,
    count: records.length,
  };
}

function errorOf(raw: string): { code?: string | null; message?: string | null } {
  try {
    const body = JSON.parse(raw) as { code?: unknown; message?: unknown };
    return {
      code: typeof body.code === "string" ? body.code : null,
      message: typeof body.message === "string" ? body.message : raw,
    };
  } catch {
    return { message: raw };
  }
}

function missingLoginColumn(status: number, raw: string): boolean {
  if (status < 400) return false;
  const error = errorOf(raw);
  const message = error.message ?? "";
  return (error.code === "42703" || error.code === "PGRST204" || status === 400) && /login/i.test(message);
}

async function defaultTransport(method: "GET", url: string, headers: Record<string, string>) {
  const response = await fetch(url, { method, headers, redirect: "manual", cache: "no-store" });
  return { status: response.status, raw: await response.text() };
}

/**
 * 最近 8 条抓取任务。owner / partner 才读。
 * login 列不在库里时退回不含该列的查询，不因此改表。
 */
export async function readRecentFetchRuns(input: {
  role: string | null;
  logsNeedLogin?: boolean;
  env?: Record<string, string | undefined>;
  transport?: Transport;
}): Promise<{ ok: true; view: FetchRunView } | { ok: false; reason: "forbidden" | "unavailable" }> {
  if (input.role !== "owner" && input.role !== "partner") return { ok: false, reason: "forbidden" };
  const env = input.env ?? process.env;
  const base = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE || "").trim();
  if (!base || !key) return { ok: false, reason: "unavailable" };
  const transport = input.transport ?? defaultTransport;
  try {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" };
    let select = SELECT_WITH_LOGIN;
    let exchanged = await transport("GET", buildFetchRunsUrl(base, select), headers);
    if (missingLoginColumn(exchanged.status, exchanged.raw)) {
      select = SELECT_PLAIN;
      exchanged = await transport("GET", buildFetchRunsUrl(base, select), headers);
    }
    if (exchanged.status >= 400) {
      if (isFetchRunsUnavailable(errorOf(exchanged.raw))) return { ok: false, reason: "unavailable" };
      return { ok: false, reason: "unavailable" };
    }
    const parsed: unknown = exchanged.raw === "" ? [] : JSON.parse(exchanged.raw);
    if (!Array.isArray(parsed)) return { ok: false, reason: "unavailable" };
    return { ok: true, view: interpretFetchRuns(parsed, input.logsNeedLogin === true) };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
