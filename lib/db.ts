import { createClient } from "@libsql/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "@/generated/prisma/client";

interface DatabaseConfig {
  url: string;
  authToken?: string;
  bootstrapSchema: boolean;
}

const SQLITE_BOOTSTRAP_DDL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "passwordHash" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Project" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "template" TEXT NOT NULL DEFAULT 'react-vite',
  "userId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "Project_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "File" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "File_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Chat" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Workspace Assistant',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "Chat_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Message" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "chatId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Message_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE INDEX IF NOT EXISTS "Project_userId_idx" ON "Project"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "File_projectId_path_key" ON "File"("projectId", "path");
CREATE INDEX IF NOT EXISTS "Message_chatId_createdAt_idx" ON "Message"("chatId", "createdAt");
`;

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  dbReadyPromise?: Promise<void>;
  dbReady?: boolean;
};

const MODEL_DELEGATES = new Set(["user", "project", "file", "chat", "message"]);

function resolveDatabaseConfig(): DatabaseConfig {
  const envUrl = process.env.DATABASE_URL?.trim();
  const authToken =
    process.env.TURSO_AUTH_TOKEN?.trim() ||
    process.env.DATABASE_AUTH_TOKEN?.trim() ||
    undefined;

  const isVercelRuntime = Boolean(process.env.VERCEL);

  if (
    envUrl &&
    (envUrl.startsWith("libsql://") ||
      envUrl.startsWith("https://") ||
      envUrl.startsWith("http://") ||
      envUrl.startsWith("wss://") ||
      envUrl.startsWith("ws://"))
  ) {
    return { url: envUrl, authToken, bootstrapSchema: false };
  }

  if (envUrl && envUrl.startsWith("file:")) {
    if (isVercelRuntime && !envUrl.startsWith("file:/tmp/")) {
      return { url: "file:/tmp/aethercode.db", bootstrapSchema: true };
    }
    return {
      url: envUrl,
      bootstrapSchema: envUrl.startsWith("file:/tmp/"),
    };
  }

  if (isVercelRuntime) {
    return { url: "file:/tmp/aethercode.db", bootstrapSchema: true };
  }

  return { url: "file:./prisma/dev.db", bootstrapSchema: false };
}

async function ensureDbReady(config: DatabaseConfig): Promise<void> {
  if (globalForPrisma.dbReady || !config.bootstrapSchema) {
    globalForPrisma.dbReady = true;
    return;
  }

  if (!globalForPrisma.dbReadyPromise) {
    globalForPrisma.dbReadyPromise = (async () => {
      const bootstrapClient = createClient({
        url: config.url,
        authToken: config.authToken,
      });
      try {
        await bootstrapClient.executeMultiple(SQLITE_BOOTSTRAP_DDL);
        globalForPrisma.dbReady = true;
      } catch (err) {
        globalForPrisma.dbReadyPromise = undefined;
        throw err;
      } finally {
        bootstrapClient.close();
      }
    })();
  }

  await globalForPrisma.dbReadyPromise;
}

function wrapModelDelegate<T extends object>(
  delegate: T,
  config: DatabaseConfig,
): T {
  return new Proxy(delegate, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return async (...args: unknown[]) => {
        if (!globalForPrisma.dbReady && config.bootstrapSchema) {
          await ensureDbReady(config);
        }
        return Reflect.apply(value, target, args);
      };
    },
  });
}

function createPrismaClient(): PrismaClient {
  const config = resolveDatabaseConfig();
  const adapter = new PrismaLibSql({
    url: config.url,
    authToken: config.authToken,
  });
  const baseClient = new PrismaClient({ adapter });

  if (!config.bootstrapSchema) {
    return baseClient;
  }

  return new Proxy(baseClient, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "$transaction" && typeof value === "function") {
        return async (...args: unknown[]) => {
          if (!globalForPrisma.dbReady) {
            await ensureDbReady(config);
          }
          return Reflect.apply(value, target, args);
        };
      }
      if (
        typeof prop === "string" &&
        MODEL_DELEGATES.has(prop) &&
        value &&
        typeof value === "object"
      ) {
        return wrapModelDelegate(value, config);
      }
      return value;
    },
  });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
