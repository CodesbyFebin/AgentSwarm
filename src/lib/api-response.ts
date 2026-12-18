/**
 * Uniform API error handling.
 *
 * Every route funnels failures through `toErrorResponse`, so a client always
 * gets `{ error: { code, message } }` with a stable code — never an HTML error
 * page or a leaked stack trace.
 */

import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "@/lib/auth";
import { StoreUnavailableError } from "@/lib/swarm-repository";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): NextResponse {
  return NextResponse.json({ error: { code, message }, ...extra }, { status });
}

export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return jsonError(error.status, error.code, error.message);
  }
  if (error instanceof StoreUnavailableError) {
    return jsonError(503, "STORE_UNAVAILABLE", error.message, {
      hint: "Set DATABASE_URL and run `bun run db:deploy`, or set SWARM_STORE=memory for a throwaway demo.",
    });
  }
  if (error instanceof ZodError) {
    return jsonError(400, "VALIDATION_FAILED", "Request body failed validation", {
      issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
  }
  const message = error instanceof Error ? error.message : "Unknown error";
  // Prisma connection problems are operational, not programmer errors.
  if (/Can't reach database server|P1001|ECONNREFUSED/i.test(message)) {
    return jsonError(503, "STORE_UNAVAILABLE", "Database is unreachable");
  }
  console.error("[api] unhandled", error);
  return jsonError(500, "INTERNAL_ERROR", "Internal server error");
}

/** Body parsing that produces a 400 instead of a 500 on malformed JSON. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ZodError([
      { code: "custom", path: [], message: "Request body is not valid JSON" } as never,
    ]);
  }
}
