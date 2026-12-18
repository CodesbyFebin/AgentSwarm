import { describe, expect, test } from "bun:test";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  generateSessionToken,
  hashSessionToken,
  isExpired,
  tokensMatch,
} from "@/lib/session-tokens";

describe("session tokens", () => {
  test("are long, unique and url-safe", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateSessionToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });

  test("hash deterministically and differ from the token", () => {
    const token = generateSessionToken();
    const hash = hashSessionToken(token);
    expect(hash).toHaveLength(64);
    expect(hash).toBe(hashSessionToken(token));
    expect(hash).not.toContain(token);
    expect(hashSessionToken(token)).not.toBe(hashSessionToken(generateSessionToken()));
  });

  test("compare in constant time", () => {
    const a = hashSessionToken("one");
    expect(tokensMatch(a, a)).toBe(true);
    expect(tokensMatch(a, hashSessionToken("two"))).toBe(false);
    expect(tokensMatch(a, "short")).toBe(false);
  });

  test("expiry is judged against a supplied clock", () => {
    const now = Date.now();
    expect(isExpired(new Date(now - 1000), now)).toBe(true);
    expect(isExpired(new Date(now + 60_000), now)).toBe(false);
    expect(isExpired("not-a-date", now)).toBe(true);
    expect(SESSION_TTL_MS).toBe(12 * 60 * 60 * 1000);
    expect(SESSION_COOKIE).toBe("swarm_session");
  });
});
