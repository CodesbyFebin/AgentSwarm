/**
 * Route handlers called directly, with the request objects Next would build.
 *
 * These cover every branch that resolves before a database call: header and
 * signature checks, JSON-RPC validation, manifest validation and the session
 * probe. Database-backed paths run in tests/integration.
 */

import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { canonicalMessage, generateKeypair, signPayload } from "@/lib/swarm-crypto";
import { POST as executePost, GET as executeGet } from "@/app/api/swarm/execute/route";
import { POST as manifestPost } from "@/app/api/swarm/manifest/route";
import { GET as capabilitiesGet } from "@/app/api/capabilities/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";

const BASE = "http://localhost:3000";

function signedRequest(
  body: unknown,
  options: { timestamp?: number; keypair?: ReturnType<typeof generateKeypair>; tamper?: boolean } = {},
) {
  const keypair = options.keypair ?? generateKeypair();
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const raw = JSON.stringify(body);
  const signature = signPayload(keypair.secretKeyB64, canonicalMessage(timestamp, raw));

  return new NextRequest(`${BASE}/api/swarm/execute`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-swarm-identity": keypair.publicKeyB64,
      "x-swarm-signature": signature,
      "x-swarm-timestamp": String(timestamp),
    },
    body: options.tamper ? JSON.stringify({ ...(body as object), id: "tampered" }) : raw,
  });
}

const envelope = {
  jsonrpc: "2.0",
  method: "generate_risk_matrix",
  params: { target_coordinates: { lat: 12.9716, lng: 77.5946 } },
  id: "req-test-1",
};

describe("POST /api/swarm/execute", () => {
  test("rejects a request with no A2A headers", async () => {
    const req = new NextRequest(`${BASE}/api/swarm/execute`, { method: "POST", body: "{}" });
    const res = await executePost(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe(-32001);
  });

  test("rejects a stale timestamp", async () => {
    const res = await executePost(signedRequest(envelope, { timestamp: Math.floor(Date.now() / 1000) - 900 }));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.code).toBe(-32002);
    expect(data.verification.signature_valid).toBe(false);
  });

  test("rejects a future timestamp outside the window", async () => {
    const res = await executePost(signedRequest(envelope, { timestamp: Math.floor(Date.now() / 1000) + 900 }));
    expect(res.status).toBe(403);
  });

  test("rejects a body altered after signing", async () => {
    const res = await executePost(signedRequest(envelope, { tamper: true }));
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe(-32003);
  });

  test("rejects a signature from a different key", async () => {
    const alice = generateKeypair();
    const mallory = generateKeypair();
    const timestamp = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify(envelope);
    const signature = signPayload(mallory.secretKeyB64, canonicalMessage(timestamp, raw));

    const req = new NextRequest(`${BASE}/api/swarm/execute`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-swarm-identity": alice.publicKeyB64,
        "x-swarm-signature": signature,
        "x-swarm-timestamp": String(timestamp),
      },
      body: raw,
    });
    const res = await executePost(req);
    expect(res.status).toBe(401);
  });

  test("rejects a correctly signed but malformed envelope", async () => {
    const res = await executePost(signedRequest({ jsonrpc: "2.0", id: "x" }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe(-32600);
    expect(data.verification.signature_valid).toBe(true);
  });

  test("GET advertises the node contract", async () => {
    const res = await executeGet();
    const data = await res.json();
    expect(data.signing_curve).toBe("Ed25519");
    expect(data.nonce_replay_prevention).toBe(true);
    expect(data.skills).toContain("generate_risk_matrix");
  });
});

describe("POST /api/swarm/manifest", () => {
  const valid = {
    id: "agent:test:manifest",
    name: "Manifest Test Node",
    version: "1.0.0",
    endpoint: "/api/swarm/execute",
    did: "did:swarm:in:0xfeedface",
    developer: "Test Org",
    pricing: { currency: "USDC", base_task_fee: 0.01 },
    skills: [
      {
        name: "generate_risk_matrix",
        description: "Returns a risk matrix for coordinates.",
        requiresApproval: false,
        riskThreshold: "LOW",
        input_schema: {},
      },
    ],
  };

  test("returns a canonical artifact with a stable digest", async () => {
    const make = () =>
      new NextRequest(`${BASE}/api/swarm/manifest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(valid),
      });

    const first = await (await manifestPost(make())).json();
    const second = await (await manifestPost(make())).json();

    expect(first.valid).toBe(true);
    expect(first.manifest.$schema).toBe("https://agentswarm.in");
    expect(first.manifest.capabilities[0].method).toBe("generate_risk_matrix");
    expect(first.manifest_hash).toHaveLength(64);
    expect(first.manifest_hash).toBe(second.manifest_hash);
  });

  test("rejects an invalid manifest with field paths", async () => {
    const req = new NextRequest(`${BASE}/api/swarm/manifest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...valid, did: "not-a-did", version: "1" }),
    });
    const res = await manifestPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.valid).toBe(false);
    expect(data.issues.map((issue: { path: string }) => issue.path)).toContain("did");
  });
});

describe("capabilities inventory", () => {
  test("describes persistence and authentication honestly", async () => {
    const res = await capabilitiesGet();
    const data = await res.json();
    expect(data.schema_version).toBe("agentswarm.capabilities/0.2");
    expect(["postgres", "memory"]).toContain(data.persistence.mode);
    expect(data.authentication.machine_callers.nonce_replay_prevention).toBe(true);
    const register = data.capabilities.find((cap: { id: string }) => cap.id === "agents.register");
    expect(register.authentication).toBe("operator-session");
    const blocked = data.capabilities.find((cap: { id: string }) => cap.id === "execution2035");
    expect(blocked.status).toBe("blocked");
  });
});

describe("auth routes", () => {
  test("session probe reports anonymous without a cookie", async () => {
    const res = await sessionGet(new NextRequest(`${BASE}/api/auth/session`));
    const data = await res.json();
    expect(data.authenticated).toBe(false);
    expect(data.operator).toBeNull();
  });

  test("login rejects a malformed body before touching the database", async () => {
    const req = new NextRequest(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    const res = await loginPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe("VALIDATION_FAILED");
  });

  test("logout without a session is a no-op, not an error", async () => {
    const res = await logoutPost(
      new NextRequest(`${BASE}/api/auth/logout`, { method: "POST", headers: { "content-type": "application/json" } }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.sessions_revoked).toBe(0);
  });

  test("logout rejects a cross-origin request", async () => {
    const res = await logoutPost(
      new NextRequest(`${BASE}/api/auth/logout`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example", host: "localhost:3000" },
      }),
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.code).toBe("BAD_ORIGIN");
  });
});
