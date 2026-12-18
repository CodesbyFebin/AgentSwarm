/**
 * Agent Registry — /api/swarm/agents
 * GET  -> list registered swarm nodes (public)
 * POST -> validate + register an agent manifest (operator session required)
 *
 * Registration writes the full card plus a hashed manifest artifact, so the
 * registry survives restarts and every registered node has an auditable
 * manifest digest.
 */

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAgent, listAgents, registerAgent } from "@/lib/swarm-store";
import { appendEvent } from "@/lib/swarm-store";
import { assertSameOrigin, requireOperator } from "@/lib/auth";
import { jsonError, toErrorResponse } from "@/lib/api-response";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { getPrisma } from "@/lib/db";
import { buildManifestArtifact } from "@/lib/manifest";
import { AgentCardZod } from "@/types/swarm";
import type { AgentCard } from "@/types/swarm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(
      { agents: await listAgents() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    await requireOperator(req);

    const limit = rateLimit(clientKey(req.headers, "agent-register"), 30, 60 * 1000);
    if (!limit.allowed) {
      return jsonError(429, "RATE_LIMITED", "Too many registrations. Slow down.", {
        retry_after_seconds: limit.retryAfterSeconds,
      });
    }

    const body = await req.json().catch(() => null);
    const parsed = AgentCardZod.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          errors: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const existing = await getAgent(data.id);
    if (existing && existing.did !== data.did) {
      return jsonError(409, "ID_CONFLICT", `Agent id '${data.id}' is already registered to another DID`);
    }

    const agent: AgentCard = {
      id: data.id,
      name: data.name,
      version: data.version,
      endpoint: data.endpoint,
      did: data.did,
      developer: data.developer,
      pricing: data.pricing,
      skills: data.skills,
      status: "ONLINE",
      registeredAt: existing?.registeredAt ?? Math.floor(Date.now() / 1000),
    };

    const saved = await registerAgent(agent);

    // Persist the canonical manifest artifact next to the agent.
    const artifact = buildManifestArtifact(data);
    const manifestHash = createHash("sha256").update(JSON.stringify(artifact)).digest("hex");
    await getPrisma().manifest.upsert({
      where: { agentDid: saved.did },
      create: {
        agentDid: saved.did,
        name: saved.name,
        capabilities: saved.skills.map((skill) => skill.name),
        version: saved.version,
        hash: manifestHash,
        artifact: artifact as unknown as object,
      },
      update: {
        name: saved.name,
        capabilities: saved.skills.map((skill) => skill.name),
        version: saved.version,
        hash: manifestHash,
        artifact: artifact as unknown as object,
      },
    });

    await appendEvent({
      event_type: "REGISTRY_SYNC",
      executing_node: "registry.agentswarm.in",
      message: `${existing ? "Updated" : "Registered"} agent ${saved.id} (manifest ${manifestHash.slice(0, 12)})`,
      metadata: { agent_id: saved.id, manifest_hash: manifestHash },
    });

    return NextResponse.json({ ok: true, agent: saved, manifest_hash: manifestHash });
  } catch (error) {
    return toErrorResponse(error);
  }
}
