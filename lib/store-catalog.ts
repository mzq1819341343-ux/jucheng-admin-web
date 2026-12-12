/**
 * 经营页上的门店名单。名字来自门店表，或来自已经有数的月度口径 / 按日店名 / 成本行。
 * 不在页面上新建门店。「石河子-聚成云上门组」不是门店。
 */

import { STORE_LABEL } from "./stores";

export const DOOR_GROUP_NAME = "石河子-聚成云上门组";

export interface NamedStore {
  id: string;
  name: string;
}

/**
 * 到店分润合计。只加名单里的店，跳过 combined 和上门组，避免新店被算进上门分润。
 */
export function sumOperatingStoreProfit(
  rows: readonly { scope: string; month: string; profit: number | null }[],
  month: string,
  storeIds: readonly string[],
): number {
  const ids = new Set(storeIds.filter((id) => !isExcludedStore(id)));
  return rows.reduce((sum, row) => {
    if (row.month !== month || !ids.has(row.scope)) return sum;
    return sum + (row.profit ?? 0);
  }, 0);
}

export function isExcludedStore(value: string | null | undefined): boolean {
  const text = value?.trim() ?? "";
  return text === "" || text === "combined" || text === DOOR_GROUP_NAME;
}

export function knownStoreName(id: string): string | null {
  if (id === "wanda" || id === "friendship") return STORE_LABEL[id];
  return null;
}

/** 已有两家店的显示名保持不变；名单里的新店用自己的店名。 */
export function labelStore(id: string, roster?: readonly NamedStore[] | null): string {
  const named = roster?.find((store) => store.id === id)?.name?.trim();
  if (named && !isExcludedStore(named)) return named;
  return knownStoreName(id) ?? "门店";
}

/**
 * pinFirst 里、并且在名单或数据中的店保持给定顺序（对比页友谊在左、报表页万达在左）。
 * 其余在名单里的店保持名单原顺序。只出现在数据里的店按名字排在后面。
 * includeIdleRoster 为假时，名单里没有经营数据、又不是 pinFirst 的店先不出现。
 */
export function listOperatingStores(input: {
  roster?: NamedStore[];
  metricScopes?: string[];
  dailyNames?: string[];
  costScopes?: string[];
  pinFirst?: string[];
  includeIdleRoster?: boolean;
}): NamedStore[] {
  const roster = (input.roster ?? []).filter((store) => !isExcludedStore(store.id) && !isExcludedStore(store.name));
  const byId = new Map(roster.map((store) => [store.id, store.name.trim() || knownStoreName(store.id) || store.id]));
  const byName = new Map(roster.map((store) => [store.name.trim(), store.id]));
  const dataIds = new Set<string>();

  const remember = (id: string, name?: string | null) => {
    if (isExcludedStore(id) || (name && isExcludedStore(name))) return;
    const trimmed = name?.trim() || "";
    const existingId = byName.get(trimmed);
    if (existingId) {
      dataIds.add(existingId);
      return;
    }
    if (byId.has(id)) {
      dataIds.add(id);
      if (trimmed) byId.set(id, trimmed);
      return;
    }
    const label = trimmed || knownStoreName(id) || id;
    if (isExcludedStore(label)) return;
    byId.set(id, label);
    byName.set(label, id);
    dataIds.add(id);
  };

  for (const scope of input.metricScopes ?? []) remember(scope, knownStoreName(scope));
  for (const name of input.dailyNames ?? []) remember(name, name);
  for (const scope of input.costScopes ?? []) remember(scope, knownStoreName(scope));

  const pin = input.pinFirst ?? [];
  const includeIdle = input.includeIdleRoster === true;
  const chosen = new Set<string>();
  const ordered: NamedStore[] = [];
  const push = (id: string) => {
    if (chosen.has(id) || !byId.has(id)) return;
    const name = byId.get(id)!;
    if (isExcludedStore(id) || isExcludedStore(name)) return;
    const idle = !dataIds.has(id);
    const pinned = pin.includes(id);
    if (idle && !includeIdle && !pinned) return;
    chosen.add(id);
    ordered.push({ id, name });
  };

  for (const id of pin) push(id);
  for (const store of roster) push(store.id);
  const rest = [...byId.keys()].filter((id) => !chosen.has(id)).sort((a, b) => (byId.get(a)!).localeCompare(byId.get(b)!, "zh-CN"));
  for (const id of rest) push(id);
  return ordered;
}
