/**
 * Canonical /.well-known/agent.json artifact.
 *
 * Shared by the validator endpoint and the registration path so the digest a
 * client previews is byte-identical to the digest the server stores.
 */

import type { AgentCardForm } from "@/types/swarm";

export function buildManifestArtifact(data: AgentCardForm) {
  return {
    $schema: "https://agentswarm.in",
    id: data.did,
    name: data.name,
    version: data.version,
    description: data.skills[0]?.description ?? "",
    endpoint: data.endpoint,
    developer: {
      organization: data.developer,
      contact: "ops@agentswarm.in",
      verification_url: "https://agentswarm.in",
    },
    security: {
      type: "Ed25519-Signature-Verification",
      supported_curves: ["Ed25519"],
      assertion_method: "JsonWebSignature2020",
    },
    pricing: {
      currency: data.pricing.currency,
      billing_mode: "metered",
      base_handshake_fee: String(data.pricing.base_task_fee),
      per_token_costs: data.pricing.token_costs
        ? {
            input: String(data.pricing.token_costs.prompt_token),
            output: String(data.pricing.token_costs.completion_token),
          }
        : undefined,
    },
    capabilities: data.skills.map((skill) => ({
      method: skill.name,
      description: skill.description,
      requiresApproval: skill.requiresApproval,
      riskThreshold: skill.riskThreshold,
      parameters: skill.input_schema,
    })),
  };
}
