/**
 * The Prisma repository, exercised against a fake client.
 *
 * This covers the logic that does not need a real database: chain assembly,
 * unique-constraint retries, row mapping and stats aggregation. The same code
 * runs against PostgreSQL in tests/integration.
 */

import { describe, expect, test } from "bun:test";
import type { PrismaClient } from "@prisma/client";
import { createPrismaRepository } from "@/lib/repositories/prisma-repository";
import { GENESIS_HASH, toMicro } from "@/lib/ledger-chain";
import type { AgentCard } from "@/types/swarm";

type Row = Record<string, any>;

function fakePrisma() {
  const state = { ledger: [] as Row[], agents: [] as Row[], events: [] as Row[], manifests: [] as Row[] };
  let failNextCreate = 0;

  const matches = (row: Row, where?: Row) =>
    !where || Object.entries(where).every(([key, value]) => row[key] === value);

  const api: any = {
    ledgerEntry: {
      findFirst: async ({ orderBy }: Row = {}) => {
        if (!state.ledger.length) return null;
        const sorted = [...state.ledger].sort((a, b) =>
          orderBy?.index === "desc" ? b.index - a.index : a.index - b.index,
        );
        return sorted[0];
      },
      findMany: async ({ orderBy, take }: Row = {}) => {
        const sorted = [...state.ledger].sort((a, b) =>
          orderBy?.index === "desc" ? b.index - a.index : a.index - b.index,
        );
        return take ? sorted.slice(0, take) : sorted;
      },
      create: async ({ data }: Row) => {
        if (failNextCreate > 0) {
          failNextCreate -= 1;
          const error = new Error("unique constraint") as Error & { code?: string };
          error.code = "P2002";
          throw error;
        }
        if (state.ledger.some((row) => row.index === data.index)) {
          const error = new Error("duplicate index") as Error & { code?: string };
          error.code = "P2002";
          throw error;
        }
        const row = { id: `l${state.ledger.length + 1}`, ...data };
        state.ledger.push(row);
        return row;
      },
      count: async ({ where }: Row = {}) => state.ledger.filter((row) => matches(row, where)).length,
      aggregate: async ({ where }: Row = {}) => {
        const rows = state.ledger.filter((row) => matches(row, where));
        return { _sum: { amountMicro: rows.reduce((acc, row) => acc + row.amountMicro, 0n) } };
      },
    },
    agent: {
      findMany: async () => [...state.agents],
      findUnique: async ({ where }: Row) => state.agents.find((row) => row.id === where.id) ?? null,
      upsert: async ({ where, create, update }: Row) => {
        const existing = state.agents.find((row) => row.id === where.id);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { createdAt: new Date(), ...create };
        state.agents.push(row);
        return row;
      },
      count: async ({ where }: Row = {}) => state.agents.filter((row) => matches(row, where)).length,
    },
    swarmEvent: {
      findFirst: async ({ orderBy }: Row = {}) => {
        if (!state.events.length) return null;
        const sorted = [...state.events].sort((a, b) =>
          orderBy?.sequenceId === "desc" ? b.sequenceId - a.sequenceId : a.sequenceId - b.sequenceId,
        );
        return sorted[0];
      },
      create: async ({ data }: Row) => {
        const row = { id: `e${state.events.length + 1}`, createdAt: new Date(), ...data };
        state.events.push(row);
        return row;
      },
      findMany: async ({ take }: Row = {}) => {
        const sorted = [...state.events].sort((a, b) => b.sequenceId - a.sequenceId);
        return take ? sorted.slice(0, take) : sorted;
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(api),
  };

  return { api: api as PrismaClient, state, failNext: (n: number) => { failNextCreate = n; } };
}

const agent: AgentCard = {
  id: "agent:test:one",
  name: "Test Node",
  version: "1.0.0",
  endpoint: "/api/swarm/execute",
  did: "did:swarm:in:0xabc",
  developer: "Test Org",
  pricing: { currency: "USDC", base_task_fee: 0.01 },
  skills: [
    {
      name: "generate_risk_matrix",
      description: "Deterministic risk matrix.",
      requiresApproval: false,
      riskThreshold: "LOW",
      input_schema: {},
    },
  ],
  status: "ONLINE",
  registeredAt: 1_700_000_000,
};

const settlement = (id: string) => ({
  transaction_id: id,
  task_id: `task_${id}`,
  method: "generate_risk_matrix",
  source: "did:key:ed25519:client",
  destination: agent.id,
  amount: 0.01,
  currency: "USDC",
  timestamp: 1_700_000_000,
  status: "SETTLED" as const,
  signature_hash: "ed25519:abc",
});

describe("prisma repository", () => {
  test("maps an AgentCard through the card column", async () => {
    const { api } = fakePrisma();
    const repo = createPrismaRepository(api);

    await repo.upsertAgent(agent);
    const loaded = await repo.getAgent(agent.id);

    expect(loaded?.name).toBe("Test Node");
    expect(loaded?.did).toBe(agent.did);
    expect(loaded?.skills).toHaveLength(1);
    expect(loaded?.pricing.base_task_fee).toBe(0.01);
    expect(loaded?.registeredAt).toBe(agent.registeredAt);
  });

  test("chains settlements and stores exact micro amounts", async () => {
    const { api } = fakePrisma();
    const repo = createPrismaRepository(api);

    const first = await repo.appendLedger(settlement("tx_1"));
    const second = await repo.appendLedger(settlement("tx_2"));

    expect(first.index).toBe(0);
    expect(first.prev_hash).toBe(GENESIS_HASH);
    expect(second.index).toBe(1);
    expect(second.prev_hash).toBe(first.hash);
    expect(second.amount_micro).toBe(toMicro(0.01).toString());
    expect(second.destination).toBe(agent.id);
  });

  test("retries when a concurrent writer takes the index", async () => {
    const { api, failNext } = fakePrisma();
    const repo = createPrismaRepository(api);

    failNext(2);
    const row = await repo.appendLedger(settlement("tx_retry"));
    expect(row.index).toBe(0);
    expect(row.transaction_id).toBe("tx_retry");
  });

  test("aggregates stats in SQL terms, not from cached state", async () => {
    const { api } = fakePrisma();
    const repo = createPrismaRepository(api);
    await repo.upsertAgent(agent);
    await repo.appendLedger(settlement("tx_a"));
    await repo.appendLedger({ ...settlement("tx_b"), status: "PENDING" });

    const stats = await repo.ledgerStats();
    expect(stats.totalTx).toBe(2);
    expect(stats.settledTx).toBe(1);
    expect(stats.pendingTx).toBe(1);
    expect(stats.volume).toBeCloseTo(0.01, 6);
    expect(stats.activeNodes).toBe(1);
  });

  test("assigns monotonic event sequence numbers", async () => {
    const { api } = fakePrisma();
    const repo = createPrismaRepository(api);
    const a = await repo.appendEvent({ event_type: "TASK_DISPATCHED", executing_node: "n", message: "1" });
    const b = await repo.appendEvent({ event_type: "PAYMENT_CLEARED", executing_node: "n", message: "2" });
    expect(a.sequence_id).toBe(1);
    expect(b.sequence_id).toBe(2);
  });
});
