import { NextResponse } from "next/server";
import { tickBriefing } from "@/lib/briefing-scheduler";

export const dynamic = "force-dynamic";

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  if (process.env.VERCEL_ENV === "production") {
    const secret = process.env.CRON_SECRET;
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
      return json({ error: "unauthorized" }, 401);
    }
  }
  const result = await tickBriefing(new Date());
  return json({
    created: result.created.length,
    lastTick: result.lastTick,
    delivered: result.created.filter((receipt) => receipt.delivered).length,
  }, 200);
}
