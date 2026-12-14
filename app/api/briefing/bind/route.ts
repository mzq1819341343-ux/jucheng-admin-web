import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/data";
import { probeFeishuApp } from "@/lib/feishu-send";

export const dynamic = "force-dynamic";

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST() {
  const user = await getCurrentUser();
  if (user.role !== "owner") return json({ error: "只有老板能绑定" }, 403);
  const probe = await probeFeishuApp();
  if (!probe.ok) return json({ bound: false, reason: probe.reason }, 200);
  return json({ bound: false, reason: probe.detail }, 200);
}
