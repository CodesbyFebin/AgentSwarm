import { describe, expect, test } from "bun:test";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "@/lib/passwords";

describe("password hashing", () => {
  test("verifies the correct password", () => {
    const stored = hashPassword("correct horse battery staple");
    expect(verifyPassword("correct horse battery staple", stored)).toBe(true);
  });

  test("rejects a wrong password", () => {
    const stored = hashPassword("correct horse battery staple");
    expect(verifyPassword("correct horse battery stapl", stored)).toBe(false);
    expect(verifyPassword("", stored)).toBe(false);
  });

  test("salts every hash", () => {
    const a = hashPassword("same password");
    const b = hashPassword("same password");
    expect(a).not.toBe(b);
    expect(verifyPassword("same password", a)).toBe(true);
    expect(verifyPassword("same password", b)).toBe(true);
  });

  test("stores parameters and never the plaintext", () => {
    const stored = hashPassword("super-secret-value");
    expect(stored.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(stored).not.toContain("super-secret-value");
    expect(stored.split("$")).toHaveLength(6);
  });

  test("rejects malformed or tampered stored hashes", () => {
    expect(verifyPassword("x", "")).toBe(false);
    expect(verifyPassword("x", "plaintext")).toBe(false);
    expect(verifyPassword("x", "scrypt$16384$8$1$notbase64$alsobad")).toBe(false);
    const stored = hashPassword("abcdefghijkl");
    const [algo, N, r, p, salt] = stored.split("$");
    expect(verifyPassword("abcdefghijkl", `${algo}$999999999$${r}$${p}$${salt}$AAAA`)).toBe(false);
  });

  test("refuses to hash an empty password", () => {
    expect(() => hashPassword("")).toThrow();
  });
});

describe("password policy", () => {
  test("accepts a long passphrase", () => {
    expect(checkPasswordPolicy("bharat-cargo-2026!").ok).toBe(true);
  });

  test("rejects short, common and oversized passwords", () => {
    expect(checkPasswordPolicy("short").ok).toBe(false);
    expect(checkPasswordPolicy("password").ok).toBe(false);
    expect(checkPasswordPolicy("password1").ok).toBe(false);
    expect(checkPasswordPolicy("x".repeat(300)).ok).toBe(false);
    expect(checkPasswordPolicy("            ").ok).toBe(false);
  });
});
