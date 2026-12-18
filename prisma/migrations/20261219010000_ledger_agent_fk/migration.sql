-- The ledger stores the registered agent's id, but the first migration tied the
-- foreign key to Agent.did. Point it at Agent.id, which is what the application
-- writes (and what the AgentCard exposes as `id`).

ALTER TABLE "LedgerEntry" DROP CONSTRAINT IF EXISTS "LedgerEntry_agentDid_fkey";

ALTER TABLE "LedgerEntry" RENAME COLUMN "agentDid" TO "agentId";

ALTER TABLE "LedgerEntry"
  ADD CONSTRAINT "LedgerEntry_agentId_fkey"
  FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "LedgerEntry_agentId_idx" ON "LedgerEntry"("agentId");
