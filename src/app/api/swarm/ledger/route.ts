/**
 * SwarmPay Ledger — /api/swarm/ledger
 * GET -> settlement history + aggregate stats (public read)
 */

import { NextResponse } from "next/server";
import { ledgerStats, listLedger } from "@/lib/swarm-store";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [stats, entries] = await Promise.all([ledgerStats(), listLedger(50)]);
    const head = entries[0] ?? null;
    return NextResponse.json(
      {
        stats,
        entries,
        chain: {
          length: stats.totalTx,
          head_hash: head?.hash ?? null,
          verify_endpoint: "/api/swarm/ledger/verify",
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
