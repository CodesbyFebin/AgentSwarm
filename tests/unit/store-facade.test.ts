import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryRepository } from "@/lib/repositories/memory-repository";
import { GENESIS_HASH } from "@/lib/ledger-chain";
import type { StoredLedgerRow, SwarmRepository } from "@/lib/swarm-repository";
import {
  appendLedger,
  getRepository,
  listLedger,
  setRepositoryForTests,
  verifyLedger,
  StoreUnavailableError,
} from "@/lib/swarm-store";

const entry = {
  transaction_id: "tx_facade_1",
  task_id: "task_1",
  method: "generate_risk_matrix",
  source: "did:key:ed25519:client",
  destination: "agent:in:swarm:bharat-cargo-router",
  amount: 0.005,
  currency: "USDC",
  timestamp: 1_700_000_000,
  status: "SETTLED" as const,
  signature_hash: "ed25519:abc",
};

afterEach(() => {
  setRepositoryForTests(null);
});

describe("store facade", () => {
  test("refuses to invent a store when nothing is configured", () => {
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(() => getRepository()).toThrow(StoreUnavailableError);
    } finally {
      if (previous !== undefined) process.env.DATABASE_URL = previous;
    }
  });

  test("delegates to the injected repository", async () => {
    const memory = createMemoryRepository();
    setRepositoryForTests(memory);

    await appendLedger(entry);
    const rows = await listLedger(10);

    expect(rows).toHaveLength(1);
    expect(rows[0].transaction_id).toBe("tx_facade_1");
  });

  test("verifies an intact chain through the facade", async () => {
    setRepositoryForTests(createMemoryRepository());
    await appendLedger(entry);
    await appendLedger({ ...entry, transaction_id: "tx_facade_2" });

    const result = await verifyLedger();
    expect(result).toEqual({ valid: true, checked: 2 });
  });

  test("detects tampering introduced behind the application's back", async () => {
    const memory = createMemoryRepository();
    await memory.appendLedger(entry);
    await memory.appendLedger({ ...entry, transaction_id: "tx_facade_3" });

    // Simulate a direct database edit: change an amount, leave the hashes.
    const tampered: SwarmRepository = {
      ...memory,
      async allLedgerRows(): Promise<StoredLedgerRow[]> {
        const rows = await memory.allLedgerRows();
        return rows.map((row, i) => (i === 1 ? { ...row, amount_micro: "999999999" } : row));
      },
    };
    setRepositoryForTests(tampered);

    const result = await verifyLedger();
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(1);
    expect(result.reason).toBe("output_hash_mismatch");
  });

  test("genesis anchor is a constant, not a stored value", async () => {
    setRepositoryForTests(createMemoryRepository());
    const first = await appendLedger(entry);
    expect(first.prev_hash).toBe(GENESIS_HASH);
    expect(first.hash).toHaveLength(64);
  });
});
