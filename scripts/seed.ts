/**
 * Idempotent seed: one operator, the demonstration registry, and the opening
 * settlement history.
 *
 *   bun run db:seed
 *
 * If OPERATOR_PASSWORD is not set, a strong password is generated and printed
 * once. Nothing is printed twice and nothing is stored in plain text.
 */

import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword, checkPasswordPolicy } from "../src/lib/passwords";
import { seedAgents, seedLedger } from "../src/lib/seed-data";
import { chainEntry, GENESIS_HASH, toMicro } from "../src/lib/ledger-chain";

const prisma = new PrismaClient();

async function seedOperator() {
  const email = (process.env.OPERATOR_EMAIL ?? "ops@agentswarm.in").trim().toLowerCase();
  const existing = await prisma.operator.findUnique({ where: { email } });
  if (existing) {
    console.log(`operator ${email} already exists - left unchanged`);
    return;
  }

  let password = process.env.OPERATOR_PASSWORD ?? "";
  let generated = false;
  if (!password) {
    password = randomBytes(18).toString("base64url");
    generated = true;
  }
  const policy = checkPasswordPolicy(password);
  if (!policy.ok) {
    console.error(`OPERATOR_PASSWORD rejected: ${policy.reason}`);
    process.exitCode = 1;
    return;
  }

  await prisma.operator.create({
    data: { email, passwordHash: hashPassword(password), role: "operator" },
  });

  console.log(`created operator ${email}`);
  if (generated) {
    console.log(`\n  one-time password: ${password}\n  Sign in at / with this, then change it.\n`);
  }
}

async function seedRegistry() {
  const agents = seedAgents();
  for (const agent of agents) {
    await prisma.agent.upsert({
      where: { id: agent.id },
      create: {
        id: agent.id,
        did: agent.did,
        name: agent.name,
        capabilities: agent.skills.map((skill) => skill.name),
        card: agent as unknown as object,
        status: agent.status,
      },
      update: {
        name: agent.name,
        capabilities: agent.skills.map((skill) => skill.name),
        card: agent as unknown as object,
        status: agent.status,
      },
    });
  }
  console.log(`registry: ${agents.length} agents present`);
}

async function seedSettlements() {
  const existing = await prisma.ledgerEntry.count();
  if (existing > 0) {
    console.log(`ledger: ${existing} rows already present - left unchanged`);
    return;
  }

  const entries = seedLedger();
  let previousHash = GENESIS_HASH;
  let previousIndex = -1;

  for (const entry of entries) {
    const amountMicro = toMicro(entry.amount);
    const chained = chainEntry(
      {
        transactionId: entry.transaction_id,
        taskId: entry.task_id,
        method: entry.method,
        source: entry.source,
        destination: entry.destination,
        amountMicro,
        currency: entry.currency,
        status: entry.status,
        timestamp: entry.timestamp,
        signatureHash: entry.signature_hash ?? null,
      },
      previousIndex,
      previousHash,
    );

    await prisma.ledgerEntry.create({
      data: {
        index: chained.index,
        transactionId: entry.transaction_id,
        taskId: entry.task_id,
        method: entry.method,
        source: entry.source,
        agentDid: entry.destination,
        amountMicro,
        amount: entry.amount,
        currency: entry.currency,
        status: entry.status,
        signatureHash: entry.signature_hash ?? null,
        outputHash: chained.outputHash,
        prevHash: chained.prevHash,
        hash: chained.hash,
        createdAt: new Date(entry.timestamp * 1000),
      },
    });

    previousHash = chained.hash;
    previousIndex = chained.index;
  }

  console.log(`ledger: ${entries.length} chained rows written`);
}

async function main() {
  await seedOperator();
  await seedRegistry();
  await seedSettlements();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
