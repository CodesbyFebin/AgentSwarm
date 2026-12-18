/**
 * Operator authentication.
 *
 * Sessions are database rows keyed by a hash of the cookie token, with a
 * sliding 12-hour expiry and a 7-day absolute ceiling. Cookie mutations also
 * require a same-origin request, which — together with SameSite=Lax — closes
 * the CSRF hole that a bare cookie would leave open.
 */

import type { NextRequest } from "next/server";
import { getPrisma } from "@/lib/db";
import { verifyPassword } from "@/lib/passwords";
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  generateSessionToken,
  hashSessionToken,
  isExpired,
} from "@/lib/session-tokens";

export interface Operator {
  id: string;
  email: string;
  role: string;
}

export interface SessionContext {
  sessionId: string;
  operator: Operator;
  expiresAt: Date;
}

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "AuthError";
  }
}

const toOperator = (row: { id: string; email: string; role: string }): Operator => ({
  id: row.id,
  email: row.email,
  role: row.role,
});

/** A pre-computed hash used to equalise timing when the email is unknown. */
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" +
  "Y2FudGd1ZXNzdGhpc2R1bW15aGFzaGZvcnRpbWluZ2VxdWFsaXNhdGlvbjA=";

export interface LoginResult {
  token: string;
  expiresAt: Date;
  operator: Operator;
}

/**
 * Verifies credentials and opens a session. Throws AuthError with a generic
 * message for every failure mode, so the endpoint never reveals whether an
 * email exists.
 */
export async function login(
  email: string,
  password: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
): Promise<LoginResult> {
  const prisma = getPrisma();
  const normalised = email.trim().toLowerCase();
  const operator = await prisma.operator.findUnique({ where: { email: normalised } });

  if (!operator || operator.disabled) {
    // Equalise timing against the "user exists" path.
    verifyPassword(password, DUMMY_HASH);
    throw new AuthError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  }

  if (!verifyPassword(password, operator.passwordHash)) {
    throw new AuthError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  }

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({
    data: {
      operatorId: operator.id,
      tokenHash: hashSessionToken(token),
      expiresAt,
      userAgent: meta.userAgent ?? null,
      ip: meta.ip ?? null,
    },
  });

  return { token, expiresAt, operator: toOperator(operator) };
}

export function readSessionToken(req: NextRequest): string | null {
  const value = req.cookies.get(SESSION_COOKIE)?.value;
  return value && value.length > 0 ? value : null;
}

/**
 * Resolves the session for a request, extending it on use (sliding expiry
 * capped by the session's original creation + absolute TTL).
 */
export async function getSession(req: NextRequest): Promise<SessionContext | null> {
  const token = readSessionToken(req);
  if (!token) return null;

  const prisma = getPrisma();
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { operator: true },
  });
  if (!session) return null;
  if (session.operator.disabled) return null;
  if (isExpired(session.expiresAt)) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  const now = Date.now();
  const remaining = session.expiresAt.getTime() - now;
  if (remaining < SESSION_TTL_MS / 2) {
    const absoluteDeadline = session.createdAt.getTime() + SESSION_ABSOLUTE_TTL_MS;
    const nextExpiry = new Date(Math.min(now + SESSION_TTL_MS, absoluteDeadline));
    if (nextExpiry.getTime() > session.expiresAt.getTime()) {
      await prisma.session
        .update({ where: { id: session.id }, data: { expiresAt: nextExpiry, lastSeenAt: new Date() } })
        .catch(() => undefined);
    }
  } else {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }

  return {
    sessionId: session.id,
    operator: toOperator(session.operator),
    expiresAt: session.expiresAt,
  };
}

/** Throws AuthError(401) when the request carries no valid session. */
export async function requireOperator(req: NextRequest): Promise<SessionContext> {
  const session = await getSession(req);
  if (!session) throw new AuthError(401, "AUTH_REQUIRED", "Sign in to perform this action");
  return session;
}

export async function logout(req: NextRequest): Promise<boolean> {
  const token = readSessionToken(req);
  if (!token) return false;
  const prisma = getPrisma();
  const result = await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  return result.count > 0;
}

/**
 * Cookie-authenticated mutations must come from our own origin. A cross-site
 * form post or fetch cannot set Origin, and browsers always send it for
 * same-origin requests with a body.
 */
export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser client (curl, tests); session cookie is still required
  const host = req.headers.get("host");
  if (!host) throw new AuthError(403, "BAD_ORIGIN", "Missing host header");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AuthError(403, "BAD_ORIGIN", "Malformed Origin header");
  }
  if (originHost !== host) {
    throw new AuthError(403, "BAD_ORIGIN", "Cross-origin request rejected");
  }
}

export interface CookieOptions {
  name: string;
  value: string;
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge?: number;
}

export function sessionCookie(token: string, expiresAt: Date): CookieOptions {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  };
}

export function clearedSessionCookie(): CookieOptions {
  return {
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}
