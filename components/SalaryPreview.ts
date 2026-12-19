"use client";

import { buildRealtimeSalary, demoRealtimeSalary } from "@/lib/salary-realtime";
import type { MistakeLineDraft } from "@/lib/salary-mistake";

// 试算只保留在当前标签页的内存中。数据和公式来自已有演示样本，不读写正式接口。
type Adjustment = { subsidy?: number; bonus?: number; mistakes?: MistakeLineDraft[] };
const adjustments = new Map<string, Adjustment>();

function previewKey(month: string, name: string) {
  return `${month}:${name}`;
}

export function setSalaryPreview(month: string, name: string, change: Adjustment) {
  const key = previewKey(month, name);
  adjustments.set(key, { ...adjustments.get(key), ...change });
}

export function readPreviewMistakes(month: string, name: string): MistakeLineDraft[] {
  const draft = adjustments.get(previewKey(month, name));
  if (draft?.mistakes) return draft.mistakes;
  const amount = demoRealtimeSalary(month).people.find(p => p.person_key === name)?.mistake_total;
  return amount ? [{ id: null, amount, reason: "示例扣款", note: null }] : [];
}

export function readSalaryPreview(month: string) {
  const { people } = demoRealtimeSalary(month);
  return buildRealtimeSalary(
    month,
    people.map(p => {
      const draft = adjustments.get(previewKey(month, p.person_key));
      return {
        person_name: p.person_key,
        base_amount: p.base,
        door_amount: p.door,
        online_amount: p.online,
        store_amount: p.store,
        accessories_amount: p.accessories,
        subsidy_amount: draft?.subsidy ?? p.subsidy,
        bonus_amount: draft?.bonus ?? p.bonus,
      };
    }),
    people.flatMap(p => readPreviewMistakes(month, p.person_key).map(line => ({
      person_name: p.person_key,
      mistake_total: line.amount,
    }))),
    { handFill: true },
  );
}
