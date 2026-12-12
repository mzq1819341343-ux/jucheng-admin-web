"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/data";
import { realMode } from "@/lib/data-core";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import {
  STORE_FORBIDDEN,
  STORE_SAVE_FAILED,
  STORE_SAVE_UNAVAILABLE,
  allocateStoreId,
  interpretStoreWrite,
  loadStoreTable,
  parseCloseStore,
  parseCreateStore,
  parseRenameStore,
  type StoreActionState,
} from "@/lib/store-admin";

const REFRESH_PATHS = [
  "/stores",
  "/",
  "/business/aihuishou/costs",
  "/business/aihuishou/compare",
  "/business/aihuishou/reports",
  "/business/aihuishou/breakdown",
  "/expenses",
  "/salary",
];

function refreshLists() {
  for (const path of REFRESH_PATHS) revalidatePath(path);
}

async function ownerContext() {
  const user = await getCurrentUser();
  if (user.role !== "owner") return { ok: false as const, message: STORE_FORBIDDEN };
  if (!realMode(user)) return { ok: false as const, message: STORE_SAVE_UNAVAILABLE };
  const supabase = await createServerSupabase();
  const read = await loadStoreTable((columns) => supabase.from("stores").select(columns));
  if (!read.columnsReady) return { ok: false as const, message: STORE_SAVE_UNAVAILABLE };
  const { data: businesses, error } = await supabase.from("businesses").select("id");
  const businessIds =
    error || !businesses
      ? []
      : businesses.flatMap((item) => (item && typeof item.id === "string" && item.id.trim() !== "" ? [item.id.trim()] : []));
  return { ok: true as const, supabase, rows: read.rows, businessIds };
}

export async function createStore(_prev: StoreActionState, formData: FormData): Promise<StoreActionState> {
  const ctx = await ownerContext();
  if (!ctx.ok) return ctx;
  const parsed = parseCreateStore({
    name: formData.get("name"),
    businessId: formData.get("business"),
    status: formData.get("status"),
    sort: formData.get("sort"),
    businesses: ctx.businessIds,
    rows: ctx.rows,
  });
  if (!parsed.ok) return parsed;
  const id = allocateStoreId(ctx.rows.map((row) => row.id));
  const written = await ctx.supabase
    .from("stores")
    .insert({
      id,
      name: parsed.value.name,
      business_id: parsed.value.businessId,
      status: parsed.value.status,
      sort: parsed.value.sort,
    })
    .select("id, name, business_id, status, sort, created_at");
  const result = interpretStoreWrite(written);
  if (result?.ok) {
    refreshLists();
    return { ok: true, message: "已新增门店。" };
  }
  return result ?? { ok: false, message: STORE_SAVE_FAILED };
}

export async function renameStore(_prev: StoreActionState, formData: FormData): Promise<StoreActionState> {
  const ctx = await ownerContext();
  if (!ctx.ok) return ctx;
  const parsed = parseRenameStore({
    id: formData.get("id"),
    name: formData.get("name"),
    rows: ctx.rows,
  });
  if (!parsed.ok) return parsed;
  if ("unchanged" in parsed) return { ok: true, message: parsed.message };
  const written = await ctx.supabase
    .from("stores")
    .update({ name: parsed.value.name })
    .eq("id", parsed.value.id)
    .select("id, name, business_id, status, sort, created_at");
  const result = interpretStoreWrite(written);
  if (result?.ok) {
    refreshLists();
    return { ok: true, message: "店名已保存。" };
  }
  return result ?? { ok: false, message: STORE_SAVE_FAILED };
}

export async function closeStore(_prev: StoreActionState, formData: FormData): Promise<StoreActionState> {
  const ctx = await ownerContext();
  if (!ctx.ok) return ctx;
  const parsed = parseCloseStore({ id: formData.get("id"), rows: ctx.rows });
  if (!parsed.ok) return parsed;
  const written = await ctx.supabase
    .from("stores")
    .update({ status: "closed" })
    .eq("id", parsed.id)
    .select("id, name, business_id, status, sort, created_at");
  const result = interpretStoreWrite(written);
  if (!result) return { ok: false, message: STORE_SAVE_FAILED };
  if (result.ok) {
    refreshLists();
    return { ok: true, message: "已停用。以前的账还在。" };
  }
  return result;
}
