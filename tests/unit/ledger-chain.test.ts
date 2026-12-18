import { describe, expect, test } from "bun:test";
import {
  GENESIS_HASH,
  chainEntry,
  chainHash,
  fromMicro,
  outputHash,
  toMicro,
  verifyChain,
  type ChainInput,
  type VerifyRow,
} from "@/lib/ledger-chain";

const base: Omit<ChainInput, "index"> = {
  transactionId: "tx_1",
  taskId: "task_1",
  method: "generate_risk_matrix",
  source: "did:key:ed25519:abc",
  destination: "agent:in:swarm:bharat-cargo-router",
  amountMicro: 5000n,
  currency: "USDC",
  status: "SETTLED",
  timestamp: 1_700_000_000,
  signatureHash: "ed25519:deadbeef",
};

function buildChain(count: number): VerifyRow[] {
  const rows: VerifyRow[] = [];
  let previous = GENESIS_HASH;
  let index = -1;
  for (let i = 0; i < count; i += 1) {
    const chained = chainEntry({ ...base, transactionId: `tx_${i}` }, index, previous);
    rows.push({
      ...base,
      transactionId: `tx_${i}`,
      index: chained.index,
      prevHash: chained.prevHash,
      outputHash: chained.outputHash,
      hash: chained.hash,
    });
    previous = chained.hash;
    index = chained.index;
  }
  return rows;
}

describe("chainEntry", () => {
  test("starts at index 0 linked to genesis", () => {
    const chained = chainEntry(base, -1, GENESIS_HASH);
    expect(chained.index).toBe(0);
    expect(chained.prevHash).toBe(GENESIS_HASH);
    expect(chained.hash).toHaveLength(64);
  });

  test("is deterministic for identical input", () => {
    const a = chainEntry(base, 4, "f".repeat(64));
    const b = chainEntry(base, 4, "f".repeat(64));
    expect(a).toEqual(b);
  });

  test("changes when any committed field changes", () => {
    const a = chainEntry(base, 0, GENESIS_HASH);
    const b = chainEntry({ ...base, amountMicro: 5001n }, 0, GENESIS_HASH);
    const c = chainEntry({ ...base, status: "PENDING" }, 0, GENESIS_HASH);
    const d = chainEntry({ ...base, timestamp: base.timestamp + 1 }, 0, GENESIS_HASH);
    expect(a.hash).not.toBe(b.hash);
    expect(a.hash).not.toBe(c.hash);
    expect(a.hash).not.toBe(d.hash);
    expect(a.outputHash).not.toBe(b.outputHash);
  });

  test("amount is committed as an exact integer, not a float", () => {
    const exact = chainEntry({ ...base, amountMicro: 5_000_000n }, 0, GENESIS_HASH);
    const off = chainEntry({ ...base, amountMicro: 5_000_001n }, 0, GENESIS_HASH);
    expect(exact.hash).not.toBe(off.hash);
  });
});

describe("verifyChain", () => {
  test("accepts an intact chain", () => {
    expect(verifyChain(buildChain(5))).toEqual({ valid: true, checked: 5 });
  });

  test("accepts an empty chain", () => {
    expect(verifyChain([])).toEqual({ valid: true, checked: 0 });
  });

  test("detects an edited amount", () => {
    const rows = buildChain(4);
    rows[2] = { ...rows[2], amountMicro: 9_999_999n };
    const result = verifyChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(2);
    expect(result.reason).toBe("output_hash_mismatch");
  });

  test("detects a deleted row", () => {
    const rows = buildChain(4);
    rows.splice(1, 1);
    const result = verifyChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(2);
    expect(result.reason).toBe("index_gap");
  });

  test("detects a rewritten chain hash", () => {
    const rows = buildChain(3);
    rows[1] = { ...rows[1], hash: "0".repeat(64) };
    const result = verifyChain(rows);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(1);
    expect(result.reason).toBe("chain_hash_mismatch");
  });

  test("detects a spliced-in row that reuses the previous hash", () => {
    const rows = buildChain(3);
    const forged = { ...rows[2], index: 3, prevHash: rows[2].hash };
    const result = verifyChain([...rows, forged]);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(3);
  });

  test("outputHash and chainHash are independent commitments", () => {
    const input: ChainInput = { ...base, index: 0 };
    expect(outputHash(input)).not.toBe(chainHash(input, GENESIS_HASH));
  });
});

describe("micro-USDC conversion", () => {
  test("round-trips whole and fractional amounts", () => {
    expect(toMicro(0.005)).toBe(5000n);
    expect(toMicro(1)).toBe(1_000_000n);
    expect(fromMicro(5000n)).toBe(0.005);
    expect(fromMicro(1_250_000n)).toBe(1.25);
  });

  test("rejects negative and non-finite amounts", () => {
    expect(() => toMicro(-1)).toThrow();
    expect(() => toMicro(Number.NaN)).toThrow();
  });
});
