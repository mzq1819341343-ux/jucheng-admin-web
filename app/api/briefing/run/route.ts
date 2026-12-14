import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/data";
import { parseRunRequest } from "@/lib/briefing-execute";
import { rememberReceipt, runManual, startBriefingScheduler } from "@/lib/briefing-scheduler";

export const dynamic = "force-dynamic";

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function GET() {
  return json({ error: "method not allowed" }, 405);
}

export async function POST(request: Request) {
  startBriefingScheduler();
  const user = await getCurrentUser();
  if (!user.demo && user.role !== "owner") return json({ error: "只有老板能跑" }, 403);
  if (user.demo && user.role !== "owner") return json({ error: "只有老板能跑" }, 403);
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const row = body && typeof body === "object" ? body as { itemId?: unknown; mode?: unknown } : null;
  if (row?.itemId === "all" || row?.mode === "manual" && (row.itemId == null || row.itemId === "all")) {
    const receipts = await runManual(new Date());
    return json({ receipts }, 200);
  }
  const result = await parseRunRequest(body, new Date());
  if (!result.ok) return json({ error: result.reason }, 400);
  await rememberReceipt(result.receipt);
  return json(result.receipt, 200);
}
