import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/data";
import { describeBind } from "@/lib/feishu-send";
import { readDesk, saveDesk } from "@/lib/briefing-store";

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
  const bind = await describeBind();
  if (bind.bound && bind.groupName) {
    const desk = readDesk();
    if (desk.groupName !== bind.groupName) await saveDesk({ ...desk, groupName: bind.groupName });
  }
  return json({ bound: bind.bound, reason: bind.bindReason, configured: bind.configured }, 200);
}
