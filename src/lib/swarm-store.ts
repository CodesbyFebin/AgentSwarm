/**
 * Swarm Store — server-authoritative registry and settlement ledger.
 *
 * This module is the only thing routes talk to. It resolves a repository once
 * and delegates everything, so the persistence engine can change without any
 * route noticing:
 *
 *   DATABASE_URL set           -> PostgreSQL via Prisma (production)
 *   SWARM_STORE=memory         -> in-memory (tests and offline demos only)
 *   neither                    -> StoreUnavailableError, surfaced as HTTP 503
 *
 * There is deliberately no silent in-memory fallback: a deployment that cannot
 * reach its database must fail loudly instead of quietly losing writes.
 */

import type { AgentCard, LedgerEntry, SwarmEvent } from "@/types/swarm";
import type {
  EventInput,
  LedgerAppendInput,
  LedgerStats,
  StoredLedgerRow,
  SwarmRepository,
} from "@/lib/swarm-repository";
import { StoreUnavailableError } from "@/lib/swarm-repository";
import { createPrismaRepository } from "@/lib/repositories/prisma-repository";
import { getPrisma } from "@/lib/db";
import { createMemoryRepository } from "@/lib/repositories/memory-repository";
import { verifyChain, type VerifyResult } from "@/lib/ledger-chain";

let cached: SwarmRepository | null = null;
let overridden: SwarmRepository | null = null;

/** Test seam: inject a repository (null restores normal resolution). */
export function setRepositoryForTests(repository: SwarmRepository | null): void {
  overridden = repository;
}

export function getRepository(): SwarmRepository {
  if (overridden) return overridden;
  if (cached) return cached;

  if (process.env.SWARM_STORE === "memory") {
    cached = createMemoryRepository();
    return cached;
  }

  if (!process.env.DATABASE_URL) {
    throw new StoreUnavailableError(
      "DATABASE_URL is not set. Point it at PostgreSQL, or set SWARM_STORE=memory for a throwaway local run.",
    );
  }

  cached = createPrismaRepository(getPrisma());
  return cached;
}

export async function resetRepository(): Promise<void> {
  if (cached?.close) await cached.close();
  cached = null;
  overridden = null;
}

/* ------------------------------------------------------------------ */
/*  Agent registry                                                     */
/* ------------------------------------------------------------------ */

export async function listAgents(): Promise<AgentCard[]> {
  return getRepository().listAgents();
}

export async function getAgent(id: string): Promise<AgentCard | undefined> {
  return getRepository().getAgent(id);
}

export async function registerAgent(agent: AgentCard): Promise<AgentCard> {
  return getRepository().upsertAgent(agent);
}

/* ------------------------------------------------------------------ */
/*  SwarmPay ledger                                                    */
/* ------------------------------------------------------------------ */

export async function listLedger(limit = 50): Promise<StoredLedgerRow[]> {
  return getRepository().listLedger(limit);
}

export async function appendLedger(entry: LedgerAppendInput): Promise<StoredLedgerRow> {
  return getRepository().appendLedger(entry);
}

export async function ledgerStats(): Promise<LedgerStats> {
  return getRepository().ledgerStats();
}

export async function ledgerVolume(): Promise<number> {
  const stats = await getRepository().ledgerStats();
  return stats.volume;
}

/** Recomputes the whole settlement chain and reports the first broken row. */
export async function verifyLedger(): Promise<VerifyResult> {
  const rows = await getRepository().allLedgerRows();
  return verifyChain(
    rows.map((row) => ({
      index: row.index,
      transactionId: row.transaction_id,
      taskId: row.task_id,
      method: row.method,
      source: row.source,
      destination: row.destination,
      amountMicro: BigInt(row.amount_micro),
      currency: row.currency,
      status: row.status,
      timestamp: row.timestamp,
      signatureHash: row.signature_hash ?? null,
      prevHash: row.prev_hash,
      hash: row.hash,
      outputHash: row.output_hash,
    })),
  );
}

/* ------------------------------------------------------------------ */
/*  Telemetry                                                          */
/* ------------------------------------------------------------------ */

export async function appendEvent(input: EventInput): Promise<SwarmEvent> {
  return getRepository().appendEvent(input);
}

export async function listEvents(limit = 50): Promise<SwarmEvent[]> {
  return getRepository().listEvents(limit);
}

export type { SwarmEvent, LedgerEntry, LedgerStats, StoredLedgerRow, EventInput };
export { StoreUnavailableError };
