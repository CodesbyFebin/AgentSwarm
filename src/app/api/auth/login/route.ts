/**
 * POST /api/auth/login — operator sign-in.
 *
 * Sets an httpOnly, SameSite=Lax session cookie. The response body carries the
 * operator identity only; the token never appears in JSON or JavaScript.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { login, sessionCookie } from "@/lib/auth";
import { jsonError, toErrorResponse } from "@/lib/api-response";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: z.string().min(1, "Password is required").max(256),
});

export async function POST(req: NextRequest) {
  try {
    const limit = rateLimit(clientKey(req.headers, "login"), 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      return jsonError(429, "RATE_LIMITED", "Too many sign-in attempts. Try again later.", {
        retry_after_seconds: limit.retryAfterSeconds,
      });
    }

    const parsed = LoginSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return jsonError(400, "VALIDATION_FAILED", "Check the email and password fields", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }

    const forwarded = req.headers.get("x-forwarded-for") ?? "";
    const ip = forwarded.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;

    const result = await login(parsed.data.email, parsed.data.password, {
      userAgent: req.headers.get("user-agent"),
      ip,
    });

    const response = NextResponse.json({
      ok: true,
      operator: result.operator,
      expires_at: result.expiresAt.toISOString(),
    });
    response.cookies.set(sessionCookie(result.token, result.expiresAt));
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}
