import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/data";
import { bindAvailability, sendPermission } from "@/lib/feishu-send";
import { startBriefingScheduler } from "@/lib/briefing-scheduler";
import { PERSIST_MISSING, readDesk, saveDesk } from "@/lib/briefing-store";
import { sanitizeAlerts, sanitizeSlots, cleanGroupName } from "@/lib/briefing";

export const dynamic = "force-dynamic";

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function viewer(role: string) {
  return role === "owner" || role === "partner";
}

export async function GET() {
  startBriefingScheduler();
  const user = await getCurrentUser();
  if (!viewer(user.role)) return json({ error: "这一页给老板看" }, 403);
  const desk = readDesk();
  const bind = bindAvailability();
  const send = sendPermission();
  return json({
    ...desk,
    persisted: false,
    persistReason: PERSIST_MISSING,
    bound: false,
    bindReason: bind.ready ? "飞书应用有配置，但还没有指定群，没有算绑上。" : bind.reason,
    sendEnabled: send.allowed,
    sendReason: send.allowed ? "" : send.reason,
  }, 200);
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (user.role !== "owner") return json({ error: "只有老板能改" }, 403);
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const row = body && typeof body === "object" ? body as { slots?: unknown; alerts?: unknown; groupName?: unknown } : {};
  const current = readDesk();
  const next = {
    ...current,
    slots: sanitizeSlots(row.slots ?? current.slots),
    alerts: sanitizeAlerts(row.alerts ?? current.alerts),
    groupName: cleanGroupName(typeof row.groupName === "string" ? row.groupName : current.groupName),
  };
  const saved = await saveDesk(next);
  return json({ ...next, ...saved, bound: false }, 200);
}
