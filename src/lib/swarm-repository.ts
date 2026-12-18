/**
 * Storage contract for the swarm registry and settlement ledger.
 *
 * The application depends on this interface, never on a concrete database.
 * Production uses the Prisma/PostgreSQL implementation; tests use the memory
 * implementation. Both must pass the same contract tests.
 */

import type { AgentCard, LedgerEntry, SwarmEvent, SwarmEventType } from "@/types/swarm";

export interface LedgerStats {
  totalTx: number;
  settledTx: number;
  pendingTx: number;
  volume: number;
  activeNodes: number;
  totalNodes: number;
}

export interface LedgerAppendInput {
  transaction_id: string;
  task_id: string;
  method: string;
  source: string;
  destination: string;
  amount: number;
  currency: string;
  timestamp: number;
  status: LedgerEntry["status"];
  signature_hash?: string;
}

export interface StoredLedgerRow extends LedgerEntry {
  index: number;
  /** Canonical integer micro-USDC, as a decimal string (BigInt-safe). */
  amount_micro: string;
  prev_hash: string;
  hash: string;
  output_hash: string;
}

export interface EventInput {
  event_type: SwarmEventType;
  executing_node: string;
  message: string;
  task_id?: string;
  metadata?: Record<string, unknown>;
}

export interface SwarmRepository {
  /* registry */
  listAgents(): Promise<AgentCard[]>;
  getAgent(id: string): Promise<AgentCard | undefined>;
  upsertAgent(agent: AgentCard): Promise<AgentCard>;

  /* ledger */
  listLedger(limit?: number): Promise<StoredLedgerRow[]>;
  appendLedger(entry: LedgerAppendInput): Promise<StoredLedgerRow>;
  ledgerStats(): Promise<LedgerStats>;
  allLedgerRows(): Promise<StoredLedgerRow[]>;

  /* telemetry */
  appendEvent(input: EventInput): Promise<SwarmEvent>;
  listEvents(limit?: number): Promise<SwarmEvent[]>;

  /** Releases connections; no-op for in-memory implementations. */
  close?(): Promise<void>;
}

export class StoreUnavailableError extends Error {
  readonly code = "STORE_UNAVAILABLE";
  constructor(message: string) {
    super(message);
    this.name = "StoreUnavailableError";
  }
}
