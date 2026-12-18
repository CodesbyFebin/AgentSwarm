/**
 * GET /api/swarm/events — durable telemetry, newest first.
 *
 * Replaces the previously client-side-only event ticker with real rows written
 * by the execute and registry routes.
 */

import { NextRequest, NextResponse } from "next/server";
import { listEvents } from "@/lib/swarm-store";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const requested = Number.parseInt(new URL(req.url).searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 200) : 50;
    const events = await listEvents(limit);
    return NextResponse.json(
      { events, count: events.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
