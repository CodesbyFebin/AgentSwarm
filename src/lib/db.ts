/**
 * Prisma client, created lazily.
 *
 * Constructing the client at import time made every route — including static
 * ones — depend on a valid DATABASE_URL. The lazy accessor keeps imports cheap
 * and lets the app boot (and report the problem as HTTP 503) when the database
 * is not configured, instead of crashing at module load.
 */

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}

/**
 * Backwards-compatible lazy handle. Property access constructs the client on
 * first use, so `import { db }` stays free.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property, receiver) {
    const client = getPrisma();
    const value = Reflect.get(client as object, property, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
  has(_target, property) {
    return property in getPrisma();
  },
});
