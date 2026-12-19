import { NextResponse } from "next/server";
import { parseRunRequest } from "@/lib/briefing-run";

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
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const result = parseRunRequest(body, new Date());
  if (!result.ok) return json({ error: result.reason }, 400);
  return json(result.receipt, 200);
}
