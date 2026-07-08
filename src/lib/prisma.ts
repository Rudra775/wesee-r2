import { PrismaClient } from "@prisma/client";

// Next.js hot-reload creates a new module scope on every file change.
// Without this guard, each reload would instantiate a fresh PrismaClient,
// quickly exhausting the database connection pool in development.
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient();

// Only cache the instance outside production — in prod, the module is
// instantiated once per process so the guard is not needed.
if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}