/** GET /api/auth/session — who am I? Never exposes the token. */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json({ authenticated: false, operator: null }, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json(
      {
        authenticated: true,
        operator: session.operator,
        expires_at: session.expiresAt.toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
