/** POST /api/auth/logout — destroys the session row and clears the cookie. */

import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin, clearedSessionCookie, logout } from "@/lib/auth";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const removed = await logout(req);
    const response = NextResponse.json({ ok: true, sessions_revoked: removed ? 1 : 0 });
    response.cookies.set(clearedSessionCookie());
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}
