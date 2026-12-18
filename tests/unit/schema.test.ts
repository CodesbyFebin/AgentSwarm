/**
 * Guards on prisma/schema.prisma itself.
 *
 * The original schema was unparseable because every block was written on a
 * single line, which is why `prisma generate` had never succeeded. These checks
 * fail fast — without a database — when that or a relation mismatch returns.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const schema = readFileSync(join(process.cwd(), "prisma", "schema.prisma"), "utf8");

describe("prisma schema", () => {
  test("has a generator and a postgresql datasource", () => {
    expect(schema).toMatch(/generator client \{/);
    expect(schema).toMatch(/datasource db \{/);
    expect(schema).toMatch(/provider\s*=\s*"postgresql"/);
  });

  test("never writes a block on a single line", () => {
    // `model X { id String }` is invalid Prisma and silently breaks generation.
    const singleLine = schema
      .split("\n")
      .filter((line) => /^\s*(model|generator|datasource)\s+\w+\s*\{[^}]*\S[^}]*\}/.test(line));
    expect(singleLine).toEqual([]);
  });

  test("declares balanced braces", () => {
    const open = (schema.match(/\{/g) ?? []).length;
    const close = (schema.match(/\}/g) ?? []).length;
    expect(open).toBe(close);
  });

  test("the ledger relates to Agent.id, not Agent.did", () => {
    // The application writes agent ids into this column; a FK on `did` fails at
    // insert time with a foreign key violation (caught once in CI).
    const ledgerBlock = schema.slice(schema.indexOf("model LedgerEntry"), schema.indexOf("model SwarmEvent"));
    expect(ledgerBlock).toMatch(/agentId\s+String/);
    expect(ledgerBlock).toMatch(/@relation\(fields:\s*\[agentId\],\s*references:\s*\[id\]/);
    expect(ledgerBlock).not.toMatch(/agentDid/);
  });

  test("manifests relate to Agent.did, which is what registration stores", () => {
    const manifestBlock = schema.slice(schema.indexOf("model Manifest"), schema.indexOf("model Task"));
    expect(manifestBlock).toMatch(/@relation\(fields:\s*\[agentDid\],\s*references:\s*\[did\]/);
  });

  test("sessions cascade on operator deletion and are indexed by expiry", () => {
    const sessionBlock = schema.slice(schema.indexOf("model Session"), schema.indexOf("model Agent"));
    expect(sessionBlock).toMatch(/onDelete:\s*Cascade/);
    expect(sessionBlock).toMatch(/@@index\(\[expiresAt\]\)/);
    expect(sessionBlock).toMatch(/tokenHash\s+String\s+@unique/);
  });

  test("money is stored as an integer micro amount, not only a float", () => {
    const ledgerBlock = schema.slice(schema.indexOf("model LedgerEntry"), schema.indexOf("model SwarmEvent"));
    expect(ledgerBlock).toMatch(/amountMicro\s+BigInt/);
  });
});
