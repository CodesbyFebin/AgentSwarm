/**
 * In-memory implementation of the swarm repository.
 *
 * This exists for tests and for `SWARM_STORE=memory` local runs — it is not a
 * production store and says so. It shares the ledger-chain helpers with the
 * Prisma implementation, so both produce byte-identical hashes.
 */

import type { AgentCard, LedgerEntry, SwarmEvent } from "@/types/swarm";
import { chainEntry, fromMicro, toMicro, GENESIS_HASH } from "@/lib/ledger-chain";
import type {
  EventInput,
  LedgerAppendInput,
  LedgerStats,
  StoredLedgerRow,
  SwarmRepository,
} from "@/lib/swarm-repository";

export interface MemoryRepositorySeed {
  agents?: AgentCard[];
  ledger?: LedgerAppendInput[];
  events?: EventInput[];
}

export function createMemoryRepository(seed: MemoryRepositorySeed = {}): SwarmRepository {
  const agents = new Map<string, AgentCard>();
  for (const agent of seed.agents ?? []) agents.set(agent.id, agent);

  const ledger: StoredLedgerRow[] = [];
  const events: SwarmEvent[] = [];
  let eventSeq = 0;

  const pushLedger = (entry: LedgerAppendInput): StoredLedgerRow => {
    if (ledger.some((row) => row.transaction_id === entry.transaction_id)) {
      const error = new Error("duplicate transaction_id") as Error & { code?: string };
      error.code = "P2002";
      throw error;
    }
    const last = ledger.length ? ledger[ledger.length - 1] : undefined;
    const amountMicro = toMicro(entry.amount);
    const chained = chainEntry(
      {
        transactionId: entry.transaction_id,
        taskId: entry.task_id,
        method: entry.method,
        source: entry.source,
        destination: entry.destination,
        amountMicro,
        currency: entry.currency,
        status: entry.status,
        timestamp: entry.timestamp,
        signatureHash: entry.signature_hash ?? null,
      },
      last ? last.index : -1,
      last ? last.hash : GENESIS_HASH,
    );
    const row: StoredLedgerRow = {
      transaction_id: entry.transaction_id,
      task_id: entry.task_id,
      method: entry.method,
      source: entry.source,
      destination: entry.destination,
      amount: fromMicro(amountMicro),
      currency: entry.currency,
      timestamp: entry.timestamp,
      status: entry.status,
      signature_hash: entry.signature_hash,
      index: chained.index,
      amount_micro: amountMicro.toString(),
      prev_hash: chained.prevHash,
      output_hash: chained.outputHash,
      hash: chained.hash,
    };
    ledger.push(row);
    return row;
  };

  for (const entry of seed.ledger ?? []) pushLedger(entry);

  const pushEvent = (input: EventInput): SwarmEvent => {
    eventSeq += 1;
    const event: SwarmEvent = {
      sequence_id: eventSeq,
      timestamp: Math.floor(Date.now() / 1000),
      event_type: input.event_type,
      executing_node: input.executing_node,
      message: input.message,
    };
    events.push(event);
    return event;
  };

  for (const input of seed.events ?? []) pushEvent(input);

  return {
    async listAgents() {
      return [...agents.values()];
    },

    async getAgent(id) {
      return agents.get(id);
    },

    async upsertAgent(agent) {
      agents.set(agent.id, agent);
      return agent;
    },

    async listLedger(limit = 50) {
      return [...ledger].sort((a, b) => b.index - a.index).slice(0, limit);
    },

    async allLedgerRows() {
      return [...ledger].sort((a, b) => a.index - b.index);
    },

    async appendLedger(entry: LedgerAppendInput) {
      return pushLedger(entry);
    },

    async ledgerStats(): Promise<LedgerStats> {
      const settled = ledger.filter((row) => row.status === "SETTLED");
      return {
        totalTx: ledger.length,
        settledTx: settled.length,
        pendingTx: ledger.filter((row) => row.status === "PENDING").length,
        volume: settled.reduce((acc, row) => acc + row.amount, 0),
        activeNodes: [...agents.values()].filter((agent) => agent.status === "ONLINE").length,
        totalNodes: agents.size,
      };
    },

    async appendEvent(input: EventInput) {
      return pushEvent(input);
    },

    async listEvents(limit = 50) {
      return [...events].sort((a, b) => b.sequence_id - a.sequence_id).slice(0, limit);
    },
  };
}

export type { LedgerEntry };
