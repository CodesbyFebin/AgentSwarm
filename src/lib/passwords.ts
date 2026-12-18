/**
 * Operator password hashing — scrypt from node:crypto, no external dependency.
 *
 * Stored format: scrypt$<N>$<r>$<p>$<salt-b64>$<hash-b64>
 * The parameters travel with the hash, so the cost can be raised later without
 * invalidating existing passwords.
 */

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 } as const;
const SALT_BYTES = 16;
const MAXMEM = 64 * 1024 * 1024;

export function hashPassword(password: string): string {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("password must be a non-empty string");
  }
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(password, salt, PARAMS.keylen, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
    maxmem: MAXMEM,
  });
  return [
    "scrypt",
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString("base64"),
    derived.toString("base64"),
  ].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  // Refuse absurd parameters from a tampered row instead of burning memory.
  if (N < 1024 || N > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], "base64");
    expected = Buffer.from(parts[5], "base64");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  try {
    const derived = scryptSync(password, salt, expected.length, { N, r, p, maxmem: MAXMEM });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface PasswordPolicyResult {
  ok: boolean;
  reason?: string;
}

/** Deliberately modest: length beats composition rules. */
export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  if (typeof password !== "string") return { ok: false, reason: "Password must be a string" };
  if (password.length < 12) return { ok: false, reason: "Use at least 12 characters" };
  if (password.length > 256) return { ok: false, reason: "Use at most 256 characters" };
  if (/^\s+$/.test(password)) return { ok: false, reason: "Password cannot be only whitespace" };
  const weak = ["password", "123456", "qwerty", "letmein", "admin", "agentswarm"];
  const lower = password.toLowerCase();
  if (weak.some((w) => lower === w || lower === w + "1")) {
    return { ok: false, reason: "That password is too common" };
  }
  return { ok: true };
}
