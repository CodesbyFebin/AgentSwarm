/**
 * Manifest Validator — /api/swarm/manifest
 * POST -> dry-run Zod validation of an agent.json manifest,
 *         returns the canonical /.well-known/agent.json artifact.
 */

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AgentCardZod } from "@/types/swarm";
import { buildManifestArtifact } from "@/lib/manifest";
import { toErrorResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = AgentCardZod.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          valid: false,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }

    const manifest = buildManifestArtifact(parsed.data);
    const hash = createHash("sha256").update(JSON.stringify(manifest)).digest("hex");

    return NextResponse.json({ valid: true, manifest, manifest_hash: hash });
  } catch (error) {
    return toErrorResponse(error);
  }
}
