/**
 * 门店维护的校验与读结果判断。页面文案不带表名和接口名。
 * 新字段读不到时只保留店名，不把失败当成已经保存。
 */

import { DOOR_GROUP_NAME, isExcludedStore, type NamedStore } from "./store-catalog";
import { STORE_LABEL, type StoreScope } from "./stores";

export const STORE_SAVE_UNAVAILABLE = "门店暂时不能保存。现在只能查看已有门店，改名和停用都还没有写入。";
export const STORE_SAVE_FAILED = "没有保存成功，门店名单没有改动。";
export const STORE_FORBIDDEN = "只有老板可以管理门店。";
export const STORE_NAME_UNCHANGED = "店名没有变化，没有另行保存。";
export const STORE_ALREADY_CLOSED = "这家店已经停用，以前的账还在。";
export const STORE_DUPLICATE = "已经有这家店了，没有重复保存。";

export type StoreStatus = "active" | "coming_soon" | "closed";

export interface StoreRow {
  id: string;
  name: string;
  businessId: string | null;
  status: StoreStatus | null;
  sort: number | null;
  createdAt: string | null;
}

export interface BusinessChoice {
  id: string;
  name: string;
}

export type StoreActionState = { ok: true; message: string } | { ok: false; message: string } | null;

const STATUSES = new Set<StoreStatus>(["active", "coming_soon", "closed"]);
const RESERVED_IDS = new Set(["combined", "company", "all"]);

export function normalizeStoreName(name: string): string {
  return name.trim().replace(/\s+/g, "").replace(/[－—–]/g, "-");
}

export function isDoorGroupName(name: string): boolean {
  return normalizeStoreName(name) === normalizeStoreName(DOOR_GROUP_NAME);
}

export function isManageableStoreRow(row: { id: string; name: string }): boolean {
  if (RESERVED_IDS.has(row.id) || isExcludedStore(row.id) || isExcludedStore(row.name)) return false;
  if (isDoorGroupName(row.id) || isDoorGroupName(row.name)) return false;
  return row.id.trim() !== "" && row.name.trim() !== "";
}

export function statusText(status: StoreStatus | null): string {
  if (status === "closed") return "已停用";
  if (status === "coming_soon") return "即将开业";
  if (status === "active") return "营业中";
  return "在营";
}

export function businessLabel(id: string | null, businesses: readonly BusinessChoice[]): string | null {
  if (!id) return null;
  return businesses.find((item) => item.id === id)?.name ?? null;
}

export function formatStoreDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(parts) ? parts : null;
}

export function compareStoreRows(a: StoreRow, b: StoreRow): number {
  const as = a.sort ?? Number.MAX_SAFE_INTEGER;
  const bs = b.sort ?? Number.MAX_SAFE_INTEGER;
  if (as !== bs) return as - bs;
  return a.name.localeCompare(b.name, "zh-CN");
}

export function sortStoreRows(rows: readonly StoreRow[]): StoreRow[] {
  return rows.filter(isManageableStoreRow).slice().sort(compareStoreRows);
}

export function openStoreOptions(rows: readonly StoreRow[]): NamedStore[] {
  return sortStoreRows(rows)
    .filter((row) => row.status !== "closed")
    .map((row) => ({ id: row.id, name: row.name }));
}

export function demoStoreRows(): StoreRow[] {
  return (Object.keys(STORE_LABEL) as StoreScope[]).map((id) => ({
    id,
    name: STORE_LABEL[id],
    businessId: null,
    status: null,
    sort: null,
    createdAt: null,
  }));
}

export function nextStoreSort(rows: readonly { sort: number | null }[]): number {
  const nums = rows
    .map((row) => row.sort)
    .filter((value): value is number => typeof value === "number" && Number.isInteger(value));
  if (nums.length === 0) return 1;
  return Math.min(999, Math.max(...nums) + 1);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function errorText(error: unknown): { code: string; message: string } {
  const row = asRecord(error);
  return {
    code: row && typeof row.code === "string" ? row.code : "",
    message: row && typeof row.message === "string" ? row.message : "",
  };
}

export function isMissingStoreColumn(error: unknown): boolean {
  const { code, message } = errorText(error);
  if (code === "42703" || code === "PGRST204") return true;
  const text = `${code} ${message}`.toLowerCase();
  return /column/.test(text) && /does not exist|schema cache|could not find|not find/.test(text);
}

export function isStoreWriteDenied(error: unknown): boolean {
  const { code, message } = errorText(error);
  if (code === "42501") return true;
  return /row-level security|permission denied|not authorized/.test(message.toLowerCase());
}

export function coerceStoreRow(value: unknown): StoreRow | null {
  const row = asRecord(value);
  if (!row || typeof row.id !== "string" || typeof row.name !== "string") return null;
  const id = row.id.trim();
  const name = row.name.trim();
  if (id === "" || name === "") return null;
  const status = typeof row.status === "string" && STATUSES.has(row.status as StoreStatus) ? (row.status as StoreStatus) : null;
  let sort: number | null = null;
  if (typeof row.sort === "number" && Number.isInteger(row.sort)) sort = row.sort;
  else if (typeof row.sort === "string" && /^-?\d+$/.test(row.sort)) sort = Number(row.sort);
  const businessId = typeof row.business_id === "string" && row.business_id.trim() !== "" ? row.business_id.trim() : null;
  const createdAt = typeof row.created_at === "string" && row.created_at.trim() !== "" ? row.created_at : null;
  return { id, name, businessId, status, sort, createdAt };
}

export function interpretStoreRead(
  extended: { data: unknown; error: unknown },
  basic: { data: unknown; error: unknown } | null,
): { rows: StoreRow[]; columnsReady: boolean } {
  const parse = (data: unknown) =>
    (Array.isArray(data) ? data : [])
      .map(coerceStoreRow)
      .filter((row): row is StoreRow => row !== null && isManageableStoreRow(row));
  if (!extended.error && Array.isArray(extended.data)) {
    return { rows: parse(extended.data), columnsReady: true };
  }
  if (basic && !basic.error && Array.isArray(basic.data)) {
    return { rows: parse(basic.data), columnsReady: false };
  }
  return { rows: [], columnsReady: false };
}

export async function loadStoreTable(
  query: (columns: string) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<{ rows: StoreRow[]; columnsReady: boolean }> {
  const extended = await query("id, name, business_id, status, sort, created_at");
  if (!extended.error && Array.isArray(extended.data)) return interpretStoreRead(extended, null);
  const basic = await query("id, name");
  return interpretStoreRead(extended, basic);
}

export function interpretStoreWrite(result: { data: unknown; error: unknown }): StoreActionState {
  if (result.error) {
    const { code } = errorText(result.error);
    if (code === "23505") return { ok: false, message: STORE_DUPLICATE };
    if (isMissingStoreColumn(result.error) || isStoreWriteDenied(result.error)) {
      return { ok: false, message: STORE_SAVE_UNAVAILABLE };
    }
    return { ok: false, message: STORE_SAVE_FAILED };
  }
  const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
  if (rows.length === 0) return { ok: false, message: STORE_SAVE_UNAVAILABLE };
  return { ok: true, message: "已保存。" };
}

export function allocateStoreId(used: Iterable<string>, random: () => string = randomSuffix): string {
  const taken = new Set(used);
  for (let i = 0; i < 12; i += 1) {
    const id = `s${random()}`;
    if (!taken.has(id) && !RESERVED_IDS.has(id) && !isExcludedStore(id) && !isDoorGroupName(id)) return id;
  }
  const fallback = `s${Date.now().toString(36)}`;
  return taken.has(fallback) ? `${fallback}x` : fallback;
}

function randomSuffix(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cleanName(raw: unknown): { ok: true; name: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "请填写店名。" };
  const name = raw.trim().replace(/\s+/g, " ");
  if (name === "") return { ok: false, message: "请填写店名。" };
  if (name.length > 40) return { ok: false, message: "店名请控制在 40 个字以内。" };
  if (/[\u0000-\u001f\u007f]/.test(name)) return { ok: false, message: "店名里有不能使用的字符。" };
  if (isDoorGroupName(name) || isExcludedStore(name)) return { ok: false, message: "这个名称不是门店，不能添加。" };
  return { ok: true, name };
}

function nameTaken(name: string, rows: readonly StoreRow[], exceptId?: string): boolean {
  const key = normalizeStoreName(name);
  return rows.some((row) => row.id !== exceptId && normalizeStoreName(row.name) === key);
}

export function parseSort(raw: unknown, fallback: number): { ok: true; value: number } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: fallback };
  const text = String(raw).trim();
  if (!/^\d{1,3}$/.test(text)) return { ok: false, message: "排序请填 0 到 999 的整数。" };
  return { ok: true, value: Number(text) };
}

export function parseCreateStore(input: {
  name: unknown;
  businessId: unknown;
  status: unknown;
  sort: unknown;
  businesses: readonly string[];
  rows: readonly StoreRow[];
}): { ok: true; value: { name: string; businessId: string; status: "active" | "coming_soon"; sort: number } } | { ok: false; message: string } {
  const name = cleanName(input.name);
  if (!name.ok) return name;
  if (nameTaken(name.name, input.rows)) return { ok: false, message: STORE_DUPLICATE };
  const businessId = typeof input.businessId === "string" ? input.businessId.trim() : "";
  if (!input.businesses.includes(businessId)) return { ok: false, message: "请选择所属业务。" };
  const status = input.status === "coming_soon" ? "coming_soon" : input.status === "active" || input.status === "" || input.status == null ? "active" : null;
  if (!status) return { ok: false, message: "请选择营业状态。" };
  const sort = parseSort(input.sort, nextStoreSort(input.rows));
  if (!sort.ok) return sort;
  return { ok: true, value: { name: name.name, businessId, status, sort: sort.value } };
}

export function parseRenameStore(input: {
  id: unknown;
  name: unknown;
  rows: readonly StoreRow[];
}): { ok: true; value: { id: string; name: string } } | { ok: false; message: string } | { ok: true; unchanged: true; message: string } {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const current = input.rows.find((row) => row.id === id);
  if (!current) return { ok: false, message: STORE_SAVE_FAILED };
  const name = cleanName(input.name);
  if (!name.ok) return name;
  if (nameTaken(name.name, input.rows, id)) return { ok: false, message: STORE_DUPLICATE };
  if (normalizeStoreName(name.name) === normalizeStoreName(current.name)) {
    return { ok: true, unchanged: true, message: STORE_NAME_UNCHANGED };
  }
  return { ok: true, value: { id, name: name.name } };
}

export function parseCloseStore(input: {
  id: unknown;
  rows: readonly StoreRow[];
}): { ok: true; id: string } | { ok: false; message: string } {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const current = input.rows.find((row) => row.id === id);
  if (!current) return { ok: false, message: STORE_SAVE_FAILED };
  if (current.status === "closed") return { ok: false, message: STORE_ALREADY_CLOSED };
  return { ok: true, id };
}

/**
 * 工资导入认店。先按名单里的店名精确对应，再保留原来的「万达 / 友谊」认法。
 * 上门组对不上任何门店。
 */
export function matchStoreScope(raw: string, stores: readonly NamedStore[] = []): string | null {
  const text = raw.trim();
  if (text === "" || isDoorGroupName(text) || isExcludedStore(text)) return null;
  const folded = text.toLowerCase();
  const exact = stores.find(
    (store) =>
      isManageableStoreRow(store) &&
      (store.name.trim().toLowerCase() === folded || store.id.toLowerCase() === folded),
  );
  if (exact) return exact.id;
  if (folded === "wanda" || text.includes("万达")) return "wanda";
  if (folded === "friendship" || text.includes("友谊")) return "friendship";
  return null;
}
