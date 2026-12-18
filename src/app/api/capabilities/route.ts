/**
 * Machine-readable inventory.
 *
 * Every capability states its real authentication, persistence and execution
 * status. If something is simulated or unavailable, it says so here — this
 * endpoint is the contract clients should trust, not the marketing copy.
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const storeMode = process.env.SWARM_STORE === "memory" ? "memory" : "postgres";

  return NextResponse.json(
    {
      schema_version: "agentswarm.capabilities/0.2",
      name: "AgentSwarm.in",
      edition: "2a-foundation",
      runtime_transport: { type: "native-http-json", mcp_required: false },
      environment: process.env.NODE_ENV === "production" ? "production" : "development",
      persistence: {
        mode: storeMode,
        engine: storeMode === "postgres" ? "postgresql" : "in-process",
        durable: storeMode === "postgres",
        ledger_integrity: "sha256-hash-chain",
        verify_endpoint: "/api/swarm/ledger/verify",
      },
      authentication: {
        operators: {
          method: "password + server-side session",
          password_hash: "scrypt (N=16384, r=8, p=1)",
          session_storage: "database row keyed by sha256(token)",
          cookie: "httpOnly, SameSite=Lax, Secure in production",
          ttl_hours: 12,
          absolute_ttl_days: 7,
          login: "POST /api/auth/login",
          logout: "POST /api/auth/logout",
          whoami: "GET /api/auth/session",
        },
        machine_callers: {
          scheme: "Ed25519",
          execute_headers: ["X-Swarm-Identity", "X-Swarm-Signature", "X-Swarm-Timestamp"],
          signed_message: "<unix_timestamp>.<exact_request_body>",
          identity_header_encoding: "base64-ed25519-public-key",
          nonce_replay_prevention: true,
          replay_window_seconds: 300,
        },
      },
      capabilities: [
        { id: "auth.login", method: "POST", path: "/api/auth/login", status: "live", authentication: "credentials", rate_limited: true },
        { id: "auth.session", method: "GET", path: "/api/auth/session", status: "live", authentication: "session-cookie" },
        { id: "auth.logout", method: "POST", path: "/api/auth/logout", status: "live", authentication: "session-cookie" },
        { id: "agents.list", method: "GET", path: "/api/swarm/agents", status: "live", persistence: storeMode, authentication: "none" },
        { id: "agents.register", method: "POST", path: "/api/swarm/agents", status: "live", persistence: storeMode, authentication: "operator-session" },
        { id: "manifest.validate", method: "POST", path: "/api/swarm/manifest", status: "live", authentication: "none" },
        { id: "risk.execute", method: "POST", path: "/api/swarm/execute", status: "live", authentication: "Ed25519", jsonrpc_method: "generate_risk_matrix", execution: "server", persistence: storeMode, payment: "simulated", nonce_replay_prevention: true },
        { id: "ledger.list", method: "GET", path: "/api/swarm/ledger", status: "live", persistence: storeMode, payment: "simulated", authentication: "none" },
        { id: "ledger.verify", method: "GET", path: "/api/swarm/ledger/verify", status: "live", integrity: "sha256-hash-chain", authentication: "none" },
        { id: "events.list", method: "GET", path: "/api/swarm/events", status: "live", persistence: storeMode, authentication: "none" },
        { id: "proof.simulate", method: "POST", path: "/api/swarm/zk-prove", status: "simulation", cryptographic_execution_proof: false, authentication: "none" },
        { id: "execution2035", method: "POST", path: "/api/swarm/execute2035", status: "blocked", authentication: "Ed25519-signed-envelope-v1", execution_accepted: false, proof_verifier_available: false },
      ],
      foundations: {
        independent_peer_runtime: { status: "not-implemented" },
        device_locked_identity: { status: "not-implemented" },
        agentic_browser: { status: "not-implemented" },
        dedicated_stablecoin_wallet: { status: "not-implemented" },
        proof_backed_execution_commits: { status: "not-implemented" },
        postgresql_tasks: { status: "live", note: "Task rows are written per signed request with a unique nonce" },
        budget_reservations: { status: "repository-only", unit: "micro-USDC", external_transfers: false },
        stark_receipt_verification: { status: "not-implemented" },
        a2a_conformance: { status: "not-verified" },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
