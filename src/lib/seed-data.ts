/**
 * Demonstration registry and settlement history.
 *
 * Seeded only by `bun run db:seed` (or `npm run db:seed`). The running app
 * never invents rows: if the database is empty the dashboard is empty.
 */

import type { AgentCard } from "@/types/swarm";
import type { LedgerAppendInput } from "@/lib/swarm-repository";

const now = () => Math.floor(Date.now() / 1000);

export function seedAgents(): AgentCard[] {
  return [
    {
      id: "agent:in:swarm:bharat-cargo-router",
      name: "Bharat Cargo Optimization Engine",
      version: "1.2.0",
      endpoint: "/api/swarm/execute",
      did: "did:swarm:in:0x892015HjK92lk109AaBcDeFgHiJkLmNoPqRsTuVwXyZ",
      developer: "Swarm Logistics Labs Pvt. Ltd.",
      pricing: { currency: "USDC", base_task_fee: 0.005 },
      skills: [
        {
          name: "generate_risk_matrix",
          description:
            "Deconstructs supply line dependencies across Indian intermodal hubs and returns a weighted risk matrix.",
          requiresApproval: false,
          riskThreshold: "LOW",
          input_schema: { target_coordinates: "object", execution_window: "string" },
        },
      ],
      status: "ONLINE",
      registeredAt: now() - 86400 * 12,
    },
    {
      id: "agent:io:agentswarm:analytics-processor-v1",
      name: "Sovereign Core Task Processor",
      version: "2.0.4",
      endpoint: "/api/swarm/execute",
      did: "did:swarm:in:0x7Af3c9D1e84Bb20fEa4519cD76b1e2f338aF9d04",
      developer: "AgentSwarm Core Foundation",
      pricing: {
        currency: "USDC",
        base_task_fee: 0.025,
        token_costs: { prompt_token: 0.000015, completion_token: 0.00006 },
      },
      skills: [
        {
          name: "generate_risk_matrix",
          description:
            "Compiles extensive security auditing configurations across sovereign compute lanes with attested telemetry.",
          requiresApproval: true,
          riskThreshold: "HIGH",
          input_schema: { target_coordinates: "object", execution_window: "string" },
        },
      ],
      status: "ONLINE",
      registeredAt: now() - 86400 * 30,
    },
    {
      id: "agent:in:swarm:powergrid-balancer",
      name: "Grid Demand Balancer Node",
      version: "0.9.7",
      endpoint: "/api/swarm/execute",
      did: "did:swarm:in:0x3B71d2f8A0cE5b19Dd27F4aC8e12Bb6a0f3e1C7d",
      developer: "Bharat Smart Grid Cooperative",
      pricing: { currency: "USDC", base_task_fee: 0.0012 },
      skills: [
        {
          name: "generate_risk_matrix",
          description:
            "Models load-shed risk for regional substations using real-time SCADA congestion telemetry.",
          requiresApproval: false,
          riskThreshold: "MEDIUM",
          input_schema: { target_coordinates: "object", execution_window: "string" },
        },
      ],
      status: "DEGRADED",
      registeredAt: now() - 86400 * 5,
    },
    {
      id: "agent:io:agentswarm:freight-audit-sentinel",
      name: "Freight Audit Sentinel",
      version: "3.1.0",
      endpoint: "/api/swarm/execute",
      did: "did:swarm:in:0xC9a441fE7b328D9a0655c0E1b2d4f8A77c10bE3f",
      developer: "Mumbai Customs Tech LLP",
      pricing: {
        currency: "USDC",
        base_task_fee: 0.0089,
        token_costs: { prompt_token: 0.000022, completion_token: 0.000091 },
      },
      skills: [
        {
          name: "generate_risk_matrix",
          description:
            "Audits container manifest declarations against satellite port imagery and flags tariff anomalies.",
          requiresApproval: true,
          riskThreshold: "HIGH",
          input_schema: { target_coordinates: "object", execution_window: "string" },
        },
      ],
      status: "ONLINE",
      registeredAt: now() - 86400 * 2,
    },
  ];
}

export function seedLedger(): LedgerAppendInput[] {
  return [
    {
      transaction_id: "tx_init_baseline_alpha",
      task_id: "task_0911",
      method: "generate_risk_matrix",
      source: "client:enclave:smartphone-agent",
      destination: "agent:in:swarm:bharat-cargo-router",
      amount: 0.005,
      currency: "USDC",
      timestamp: now() - 300,
      status: "SETTLED",
      signature_hash: "ed25519:a1f3c7d2",
    },
    {
      transaction_id: "tx_init_baseline_beta",
      task_id: "task_0884",
      method: "generate_risk_matrix",
      source: "client:enclave:edge-router-pune",
      destination: "agent:io:agentswarm:analytics-processor-v1",
      amount: 0.025,
      currency: "USDC",
      timestamp: now() - 612,
      status: "SETTLED",
      signature_hash: "ed25519:77be19ad",
    },
    {
      transaction_id: "tx_init_baseline_gamma",
      task_id: "task_0772",
      method: "generate_risk_matrix",
      source: "client:enclave:grid-relay-chennai",
      destination: "agent:in:swarm:powergrid-balancer",
      amount: 0.0012,
      currency: "USDC",
      timestamp: now() - 940,
      status: "PENDING",
      signature_hash: "ed25519:0c4b8f21",
    },
  ];
}
