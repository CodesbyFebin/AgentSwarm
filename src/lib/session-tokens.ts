/**
 * Session tokens.
 *
 * The bearer token is 32 random bytes, base64url encoded. Only its SHA-256
 * hash is stored, so a database dump does not hand over live sessions. The raw
 * token lives exclusively in an httpOnly cookie.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "swarm_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** Sessions are extended on use, but never past this hard ceiling. */
export const SESSION_ABSOLUTE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  const pepper = process.env.SESSION_SECRET ?? "";
  return createHash("sha256").update(`${pepper}:${token}`).digest("hex");
}

/** Constant-time comparison for token hashes (defence in depth). */
export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function isExpired(expiresAt: Date | string | number, now: number = Date.now()): boolean {
  const value = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return !Number.isFinite(value) || value <= now;
}
