/**
 * End-to-end tests against a real PostgreSQL database.
 *
 * Skipped unless DATABASE_URL is set:
 *
 *   DATABASE_URL=postgres://... bun run test:integration
 *
 * CI provisions a throwaway Postgres service and runs
 * `prisma migrate deploy` before this file.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "@/lib/passwords";
import { canonicalMessage, generateKeypair, signPayload } from "@/lib/swarm-crypto";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as agentsGet, POST as agentsPost } from "@/app/api/swarm/agents/route";
import { GET as ledgerGet } from "@/app/api/swarm/ledger/route";
import { GET as verifyGet } from "@/app/api/swarm/ledger/verify/route";
import { GET as eventsGet } from "@/app/api/swarm/events/route";
import { POST as executePost } from "@/app/api/swarm/execute/route";

const BASE = "http://localhost:3000";
const enabled = Boolean(process.env.DATABASE_URL);
const suite = enabled ? describe : describe.skip;

const suffix = Math.random().toString(36).slice(2, 8);
const email = `ci-${suffix}@agentswarm.test`;
const password = "ci-password-value-2026";
const prisma = enabled ? new PrismaClient() : null;

let cookie = "";

function request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return new NextRequest(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(init.headers ?? {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

function captureCookie(res: Response): void {
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
}

suite("postgres-backed API", () => {
  beforeAll(async () => {
    await prisma!.operator.create({
      data: { email, passwordHash: hashPassword(password), role: "operator" },
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.operator.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  test("login sets an httpOnly session cookie", async () => {
    const res = await loginPost(request("/api/auth/login", { method: "POST", body: { email, password } }));
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("swarm_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
    captureCookie(res);

    const data = await res.json();
    expect(data.operator.email).toBe(email);
    expect(JSON.stringify(data)).not.toContain("swarm_session");
  });

  test("login rejects a wrong password without revealing the account", async () => {
    const res = await loginPost(
      request("/api/auth/login", { method: "POST", body: { email, password: "wrong-password-value" } }),
    );
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe("INVALID_CREDENTIALS");
  });

  test("the session probe recognises the cookie", async () => {
    const res = await sessionGet(request("/api/auth/session"));
    const data = await res.json();
    expect(data.authenticated).toBe(true);
    expect(data.operator.email).toBe(email);
  });

  test("registration is refused without a session", async () => {
    const saved = cookie;
    cookie = "";
    const res = await agentsPost(
      request("/api/swarm/agents", {
        method: "POST",
        body: {
          id: `agent:ci:anon:${suffix}`,
          name: "Anon Node",
          version: "1.0.0",
          endpoint: "/api/swarm/execute",
          did: `did:swarm:in:0xanon${suffix}`,
          developer: "CI",
          pricing: { currency: "USDC", base_task_fee: 0.01 },
          skills: [
            {
              name: "generate_risk_matrix",
              description: "Deterministic risk matrix for tests.",
              requiresApproval: false,
              riskThreshold: "LOW",
              input_schema: {},
            },
          ],
        },
      }),
    );
    cookie = saved;
    expect(res.status).toBe(401);
  });

  test("an operator can register an agent, and it survives a re-read", async () => {
    const id = `agent:ci:${suffix}`;
    const res = await agentsPost(
      request("/api/swarm/agents", {
        method: "POST",
        body: {
          id,
          name: "CI Registered Node",
          version: "1.0.0",
          endpoint: "/api/swarm/execute",
          did: `did:swarm:in:0xci${suffix}`,
          developer: "CI",
          pricing: { currency: "USDC", base_task_fee: 0.01 },
          skills: [
            {
              name: "generate_risk_matrix",
              description: "Deterministic risk matrix for tests.",
              requiresApproval: false,
              riskThreshold: "LOW",
              input_schema: {},
            },
          ],
        },
      }),
    );
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created.ok).toBe(true);
    expect(created.manifest_hash).toHaveLength(64);

    const list = await (await agentsGet()).json();
    expect(list.agents.some((agent: { id: string }) => agent.id === id)).toBe(true);
  });

  test("a signed request settles into the ledger and is refused on replay", async () => {
    const keypair = generateKeypair();
    const body = {
      jsonrpc: "2.0",
      method: "generate_risk_matrix",
      params: { target_coordinates: { lat: 19.076, lng: 72.8777 } },
      id: `req-ci-${suffix}`,
    };
    const timestamp = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify(body);
    const signature = signPayload(keypair.secretKeyB64, canonicalMessage(timestamp, raw));

    const build = () =>
      new NextRequest(`${BASE}/api/swarm/execute`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-swarm-identity": keypair.publicKeyB64,
          "x-swarm-signature": signature,
          "x-swarm-timestamp": String(timestamp),
        },
        body: raw,
      });

    const first = await executePost(build());
    expect(first.status).toBe(200);
    const data = await first.json();
    expect(data.result.status).toBe("completed");
    expect(data.result.ledger.index).toBeGreaterThanOrEqual(0);
    expect(data.result.ledger.hash).toHaveLength(64);

    // Same signed envelope again: the nonce is already spent.
    const replay = await executePost(build());
    expect(replay.status).toBe(409);
    const replayData = await replay.json();
    expect(replayData.error.code).toBe(-32004);
  });

  test("the ledger lists the settlement and the chain verifies", async () => {
    const ledger = await (await ledgerGet()).json();
    expect(ledger.stats.totalTx).toBeGreaterThan(0);
    expect(ledger.entries[0].hash).toHaveLength(64);

    const verify = await verifyGet();
    expect(verify.status).toBe(200);
    const result = await verify.json();
    expect(result.valid).toBe(true);
    expect(result.rows_checked).toBeGreaterThan(0);
  });

  test("telemetry records the dispatch, verification and settlement", async () => {
    const events = await (await eventsGet(request("/api/swarm/events?limit=20"))).json();
    const types = events.events.map((event: { event_type: string }) => event.event_type);
    expect(types).toContain("TASK_DISPATCHED");
    expect(types).toContain("CREDENTIALS_VERIFIED");
    expect(types).toContain("PAYMENT_CLEARED");
  });

  test("logout revokes the session", async () => {
    const res = await logoutPost(request("/api/auth/logout", { method: "POST" }));
    expect(res.status).toBe(200);
    expect((await res.json()).sessions_revoked).toBe(1);

    const after = await sessionGet(request("/api/auth/session"));
    expect((await after.json()).authenticated).toBe(false);
  });
});
