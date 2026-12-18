/**
 * Contract tests. Both repository implementations must satisfy these; the
 * memory implementation runs here, the Prisma one runs in tests/integration.
 */

import { describe, expect, test } from "bun:test";
import { createMemoryRepository } from "@/lib/repositories/memory-repository";
import type { LedgerAppendInput } from "@/lib/swarm-repository";
import type { AgentCard } from "@/types/swarm";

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
      description: "Returns a deterministic risk matrix for a coordinate pair.",
      requiresApproval: false,
      riskThreshold: "LOW",
      input_schema: {},
    },
  ],
  status: "ONLINE",
  registeredAt: 1_700_000_000,
};

const settlement = (id: string, amount = 0.01): LedgerAppendInput => ({
  transaction_id: id,
  task_id: `task_${id}`,
  method: "generate_risk_matrix",
  source: "did:key:ed25519:client",
  destination: agent.id,
  amount,
  currency: "USDC",
  timestamp: 1_700_000_000,
  status: "SETTLED",
  signature_hash: "ed25519:abc",
});

describe("registry", () => {
  test("registers, reads and lists agents", async () => {
    const repo = createMemoryRepository();
    expect(await repo.listAgents()).toEqual([]);

    await repo.upsertAgent(agent);
    expect(await repo.getAgent(agent.id)).toEqual(agent);
    expect(await repo.listAgents()).toHaveLength(1);

    await repo.upsertAgent({ ...agent, name: "Renamed" });
    const list = await repo.listAgents();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("Renamed");
  });

  test("returns undefined for an unknown agent", async () => {
    const repo = createMemoryRepository();
    expect(await repo.getAgent("nope")).toBeUndefined();
  });
});

describe("ledger", () => {
  test("chains rows in order from genesis", async () => {
    const repo = createMemoryRepository();
    const first = await repo.appendLedger(settlement("tx_1"));
    const second = await repo.appendLedger(settlement("tx_2"));

    expect(first.index).toBe(0);
    expect(second.index).toBe(1);
    expect(second.prev_hash).toBe(first.hash);
    expect(first.prev_hash).toBe("0".repeat(64));
    expect(second.hash).not.toBe(first.hash);
  });

  test("keeps the exact micro amount alongside the display amount", async () => {
    const repo = createMemoryRepository();
    const row = await repo.appendLedger(settlement("tx_precise", 0.000001));
    expect(row.amount_micro).toBe("1");
    expect(row.amount).toBe(0.000001);
  });

  test("refuses a duplicate transaction id", async () => {
    const repo = createMemoryRepository();
    await repo.appendLedger(settlement("tx_dup"));
    await expect(repo.appendLedger(settlement("tx_dup"))).rejects.toThrow();
  });

  test("lists newest first and honours the limit", async () => {
    const repo = createMemoryRepository();
    for (const id of ["a", "b", "c"]) await repo.appendLedger(settlement(id));
    const rows = await repo.listLedger(2);
    expect(rows.map((row) => row.transaction_id)).toEqual(["c", "b"]);
  });

  test("computes stats from stored rows only", async () => {
    const repo = createMemoryRepository();
    await repo.upsertAgent(agent);
    await repo.appendLedger(settlement("tx_s1", 0.01));
    await repo.appendLedger(settlement("tx_s2", 0.02));
    await repo.appendLedger({ ...settlement("tx_p1", 0.5), status: "PENDING" });

    const stats = await repo.ledgerStats();
    expect(stats.totalTx).toBe(3);
    expect(stats.settledTx).toBe(2);
    expect(stats.pendingTx).toBe(1);
    expect(stats.volume).toBeCloseTo(0.03, 6);
    expect(stats.activeNodes).toBe(1);
    expect(stats.totalNodes).toBe(1);
  });

  test("an empty repository reports zero, not a demo baseline", async () => {
    const repo = createMemoryRepository();
    expect(await repo.ledgerStats()).toEqual({
      totalTx: 0,
      settledTx: 0,
      pendingTx: 0,
      volume: 0,
      activeNodes: 0,
      totalNodes: 0,
    });
  });
});

describe("telemetry", () => {
  test("assigns gap-free sequence numbers", async () => {
    const repo = createMemoryRepository();
    const a = await repo.appendEvent({ event_type: "TASK_DISPATCHED", executing_node: "n1", message: "one" });
    const b = await repo.appendEvent({ event_type: "PAYMENT_CLEARED", executing_node: "n2", message: "two" });
    expect(a.sequence_id).toBe(1);
    expect(b.sequence_id).toBe(2);

    const list = await repo.listEvents(10);
    expect(list.map((event) => event.sequence_id)).toEqual([2, 1]);
  });
});
