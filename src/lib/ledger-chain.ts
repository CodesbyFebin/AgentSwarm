/**
 * SwarmPay hash chain — pure, dependency-free, testable without a database.
 *
 * Every ledger row commits to the hash of the row before it. Editing or
 * deleting any settled row invalidates every later hash, so /api/swarm/ledger/verify
 * can prove the settlement history is intact instead of merely claiming it.
 */

import { createHash } from "node:crypto";

/** Fixed genesis anchor: the chain always starts from this value. */
export const GENESIS_HASH = "0".repeat(64);

export interface ChainInput {
  index: number;
  transactionId: string;
  taskId: string;
  method: string;
  source: string;
  destination: string;
  amountMicro: bigint;
  currency: string;
  status: string;
  /** Unix seconds. */
  timestamp: number;
  signatureHash?: string | null;
}

/**
 * Deterministic serialisation. Field order is fixed and amounts are strings,
 * so the same row always produces the same bytes on any runtime.
 */
export function canonicalLedgerPayload(input: ChainInput): string {
  return JSON.stringify([
    input.index,
    input.transactionId,
    input.taskId,
    input.method,
    input.source,
    input.destination,
    input.amountMicro.toString(),
    input.currency,
    input.status,
    input.timestamp,
    input.signatureHash ?? "",
  ]);
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Hash of the settlement content itself, independent of chain position. */
export function outputHash(input: ChainInput): string {
  return sha256(canonicalLedgerPayload(input));
}

/** Hash of this row bound to the previous row's hash. */
export function chainHash(input: ChainInput, prevHash: string): string {
  return sha256(`${prevHash}:${canonicalLedgerPayload(input)}`);
}

export interface ChainedFields {
  index: number;
  prevHash: string;
  outputHash: string;
  hash: string;
}

/** Computes the chain fields for a row that will follow `previousHash`. */
export function chainEntry(
  input: Omit<ChainInput, "index">,
  previousIndex: number,
  previousHash: string,
): ChainedFields {
  const index = previousIndex + 1;
  const full: ChainInput = { ...input, index };
  const outHash = outputHash(full);
  return {
    index,
    prevHash: previousHash,
    outputHash: outHash,
    hash: chainHash(full, previousHash),
  };
}

export interface VerifyRow extends ChainInput {
  prevHash: string;
  hash: string;
  outputHash: string;
}

export interface VerifyResult {
  valid: boolean;
  checked: number;
  brokenAt?: number;
  reason?: string;
}

/** Recomputes the whole chain from genesis and reports the first broken row. */
export function verifyChain(rows: VerifyRow[]): VerifyResult {
  let previous = GENESIS_HASH;
  let expectedIndex = 0;

  for (const row of rows) {
    if (row.index !== expectedIndex) {
      return { valid: false, checked: expectedIndex, brokenAt: row.index, reason: "index_gap" };
    }
    if (row.prevHash !== previous) {
      return { valid: false, checked: expectedIndex, brokenAt: row.index, reason: "prev_hash_mismatch" };
    }
    const recomputedOutput = outputHash(row);
    if (recomputedOutput !== row.outputHash) {
      return { valid: false, checked: expectedIndex, brokenAt: row.index, reason: "output_hash_mismatch" };
    }
    const recomputed = chainHash(row, previous);
    if (recomputed !== row.hash) {
      return { valid: false, checked: expectedIndex, brokenAt: row.index, reason: "chain_hash_mismatch" };
    }
    previous = row.hash;
    expectedIndex += 1;
  }

  return { valid: true, checked: expectedIndex };
}

/** USDC has 6 decimals; all settlement arithmetic happens in integers. */
export const MICRO_PER_UNIT = 1_000_000;

export function toMicro(amount: number): bigint {
  if (!Number.isFinite(amount) || amount < 0) throw new Error("amount must be a non-negative number");
  return BigInt(Math.round(amount * MICRO_PER_UNIT));
}

export function fromMicro(micro: bigint): number {
  return Number(micro) / MICRO_PER_UNIT;
}
