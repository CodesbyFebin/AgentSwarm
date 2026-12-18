/**
 * PostgreSQL implementation of the swarm repository (Prisma).
 *
 * Every write that touches the chain runs inside a transaction and retries on
 * a unique-constraint race, so two concurrent settlements can never occupy the
 * same index.
 */

import type { PrismaClient } from "@prisma/client";
import type { AgentCard, LedgerEntry, SwarmEvent, SwarmEventType } from "@/types/swarm";
import {
  chainEntry,
  fromMicro,
  toMicro,
  GENESIS_HASH,
} from "@/lib/ledger-chain";
import type {
  EventInput,
  LedgerAppendInput,
  LedgerStats,
  StoredLedgerRow,
  SwarmRepository,
} from "@/lib/swarm-repository";

const MAX_CHAIN_RETRIES = 5;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";

const toSeconds = (value: Date | string): number =>
  Math.floor((value instanceof Date ? value.getTime() : Date.parse(value)) / 1000);

type AgentRow = {
  id: string;
  did: string;
  name: string;
  capabilities: string[];
  card: unknown;
  status: string;
  createdAt: Date;
};

function toAgentCard(row: AgentRow): AgentCard {
  const card = (row.card ?? {}) as Partial<AgentCard>;
  return {
    id: row.id,
    name: card.name ?? row.name,
    version: card.version ?? "0.0.0",
    endpoint: card.endpoint ?? "/api/swarm/execute",
    did: row.did,
    developer: card.developer ?? "unknown",
    pricing: card.pricing ?? { currency: "USDC", base_task_fee: 0 },
    skills: card.skills ?? [],
    publicKey: card.publicKey,
    status: (row.status as AgentCard["status"]) ?? "ONLINE",
    registeredAt: card.registeredAt ?? toSeconds(row.createdAt),
  };
}

type LedgerRow = {
  index: number;
  transactionId: string;
  taskId: string;
  method: string;
  source: string;
  agentDid: string;
  amountMicro: bigint;
  currency: string;
  status: string;
  signatureHash: string | null;
  outputHash: string;
  prevHash: string;
  hash: string;
  createdAt: Date;
};

function toLedgerRow(row: LedgerRow): StoredLedgerRow {
  const entry: LedgerEntry = {
    transaction_id: row.transactionId,
    task_id: row.taskId,
    method: row.method,
    source: row.source,
    destination: row.agentDid,
    amount: fromMicro(row.amountMicro),
    currency: row.currency,
    timestamp: toSeconds(row.createdAt),
    status: row.status as LedgerEntry["status"],
    signature_hash: row.signatureHash ?? undefined,
  };
  return {
    ...entry,
    index: row.index,
    amount_micro: row.amountMicro.toString(),
    prev_hash: row.prevHash,
    hash: row.hash,
    output_hash: row.outputHash,
  };
}

type EventRow = {
  sequenceId: number;
  eventType: string;
  executingNode: string;
  message: string;
  createdAt: Date;
};

const toEvent = (row: EventRow): SwarmEvent => ({
  sequence_id: row.sequenceId,
  timestamp: toSeconds(row.createdAt),
  event_type: row.eventType as SwarmEventType,
  executing_node: row.executingNode,
  message: row.message,
});

export function createPrismaRepository(prisma: PrismaClient): SwarmRepository {
  return {
    async listAgents() {
      const rows = await prisma.agent.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
      return rows.map(toAgentCard);
    },

    async getAgent(id) {
      const row = await prisma.agent.findUnique({ where: { id } });
      return row ? toAgentCard(row) : undefined;
    },

    async upsertAgent(agent: AgentCard) {
      const data = {
        did: agent.did,
        name: agent.name,
        capabilities: agent.skills.map((skill) => skill.name),
        card: agent as unknown as object,
        status: agent.status,
      };
      const row = await prisma.agent.upsert({
        where: { id: agent.id },
        create: { id: agent.id, ...data },
        update: data,
      });
      return toAgentCard(row);
    },

    async listLedger(limit = 50) {
      const rows = await prisma.ledgerEntry.findMany({ orderBy: { index: "desc" }, take: limit });
      return rows.map(toLedgerRow);
    },

    async allLedgerRows() {
      const rows = await prisma.ledgerEntry.findMany({ orderBy: { index: "asc" } });
      return rows.map(toLedgerRow);
    },

    async appendLedger(entry: LedgerAppendInput) {
      const amountMicro = toMicro(entry.amount);

      for (let attempt = 0; attempt < MAX_CHAIN_RETRIES; attempt += 1) {
        try {
          return await prisma.$transaction(async (tx) => {
            const last = await tx.ledgerEntry.findFirst({ orderBy: { index: "desc" } });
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

            const row = await tx.ledgerEntry.create({
              data: {
                index: chained.index,
                transactionId: entry.transaction_id,
                taskId: entry.task_id,
                method: entry.method,
                source: entry.source,
                agentDid: entry.destination,
                amountMicro,
                amount: entry.amount,
                currency: entry.currency,
                status: entry.status,
                signatureHash: entry.signature_hash ?? null,
                outputHash: chained.outputHash,
                prevHash: chained.prevHash,
                hash: chained.hash,
                createdAt: new Date(entry.timestamp * 1000),
              },
            });
            return toLedgerRow(row);
          });
        } catch (error) {
          if (isUniqueViolation(error) && attempt < MAX_CHAIN_RETRIES - 1) continue;
          throw error;
        }
      }
      throw new Error("ledger append failed after retries");
    },

    async ledgerStats(): Promise<LedgerStats> {
      const [totalTx, settled, pending, settledSum, activeNodes, totalNodes] = await Promise.all([
        prisma.ledgerEntry.count(),
        prisma.ledgerEntry.count({ where: { status: "SETTLED" } }),
        prisma.ledgerEntry.count({ where: { status: "PENDING" } }),
        prisma.ledgerEntry.aggregate({ _sum: { amountMicro: true }, where: { status: "SETTLED" } }),
        prisma.agent.count({ where: { status: "ONLINE" } }),
        prisma.agent.count(),
      ]);
      return {
        totalTx,
        settledTx: settled,
        pendingTx: pending,
        volume: fromMicro(settledSum._sum.amountMicro ?? BigInt(0)),
        activeNodes,
        totalNodes,
      };
    },

    async appendEvent(input: EventInput) {
      for (let attempt = 0; attempt < MAX_CHAIN_RETRIES; attempt += 1) {
        try {
          return await prisma.$transaction(async (tx) => {
            const last = await tx.swarmEvent.findFirst({ orderBy: { sequenceId: "desc" } });
            const row = await tx.swarmEvent.create({
              data: {
                sequenceId: (last ? last.sequenceId : 0) + 1,
                eventType: input.event_type,
                executingNode: input.executing_node,
                message: input.message,
                taskId: input.task_id ?? null,
                metadata: (input.metadata ?? undefined) as object | undefined,
              },
            });
            return toEvent(row);
          });
        } catch (error) {
          if (isUniqueViolation(error) && attempt < MAX_CHAIN_RETRIES - 1) continue;
          throw error;
        }
      }
      throw new Error("event append failed after retries");
    },

    async listEvents(limit = 50) {
      const rows = await prisma.swarmEvent.findMany({ orderBy: { sequenceId: "desc" }, take: limit });
      return rows.map(toEvent);
    },
  };
}
