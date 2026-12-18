/**
 * GET /api/swarm/ledger/verify
 *
 * Recomputes every settlement hash from genesis and reports the first row that
 * does not match. This is what makes "tamper-evident" a checkable claim rather
 * than a label.
 */

import { NextResponse } from "next/server";
import { verifyLedger } from "@/lib/swarm-store";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await verifyLedger();
    return NextResponse.json(
      {
        valid: result.valid,
        rows_checked: result.checked,
        broken_at_index: result.brokenAt ?? null,
        reason: result.reason ?? null,
        checked_at: new Date().toISOString(),
      },
      { status: result.valid ? 200 : 409, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
