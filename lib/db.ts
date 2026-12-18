import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function resolveSqliteUrl(): string {
  const envUrl = process.env.DATABASE_URL?.trim();
  if (envUrl && envUrl.startsWith("file:")) {
    return envUrl;
  }
  return "file:./prisma/dev.db";
}

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaLibSql({
    url: resolveSqliteUrl(),
  });
  return new PrismaClient({ adapter });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
