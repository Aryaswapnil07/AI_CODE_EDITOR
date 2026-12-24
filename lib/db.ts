import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { get as getBlob, put as putBlob } from "@vercel/blob";
import { PrismaClient } from "@/generated/prisma/client";

interface DatabaseConfig {
  url: string;
  authToken?: string;
  bootstrapSchema: boolean;
  useBlobSync: boolean;
}

const SERVERLESS_DB_PATH = "/tmp/aethercode.db";
const BLOB_STATE_KEY = "aethercode/state.db";
const BLOB_FRESHNESS_WINDOW_MS = 1500;

const SQLITE_BOOTSTRAP_DDL = `
PRAGMA journal_mode = DELETE;
PRAGMA busy_timeout = 5000;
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

const MODEL_DELEGATES = new Set(["user", "project", "file", "chat", "message"]);
const MUTATION_METHODS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  baseClient?: PrismaClient;
  dbReady?: boolean;
  dbReadyPromise?: Promise<void>;
  blobEtag?: string;
  lastBlobCheckAt?: number;
  dbLockChain?: Promise<unknown>;
};

function hasBlobCredentials(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      (process.env.BLOB_STORE_ID?.trim() && process.env.VERCEL_OIDC_TOKEN?.trim())
  );
}

function resolveDatabaseConfig(): DatabaseConfig {
  const envUrl = process.env.DATABASE_URL?.trim();
  const authToken =
    process.env.TURSO_AUTH_TOKEN?.trim() ||
    process.env.DATABASE_AUTH_TOKEN?.trim() ||
    undefined;

  const isVercelRuntime = Boolean(process.env.VERCEL);
  const blobEnabled = isVercelRuntime && hasBlobCredentials();

  if (
    envUrl &&
    (envUrl.startsWith("libsql://") ||
      envUrl.startsWith("https://") ||
      envUrl.startsWith("http://") ||
      envUrl.startsWith("wss://") ||
      envUrl.startsWith("ws://"))
  ) {
    return {
      url: envUrl,
      authToken,
      bootstrapSchema: false,
      useBlobSync: false,
    };
  }

  if (envUrl && envUrl.startsWith("file:")) {
    if (isVercelRuntime && !envUrl.startsWith("file:/tmp/")) {
      return {
        url: `file:${SERVERLESS_DB_PATH}`,
        bootstrapSchema: true,
        useBlobSync: blobEnabled,
      };
    }
    return {
      url: envUrl,
      bootstrapSchema: envUrl.startsWith("file:/tmp/"),
      useBlobSync: envUrl.startsWith("file:/tmp/") && blobEnabled,
    };
  }

  if (isVercelRuntime) {
    return {
      url: `file:${SERVERLESS_DB_PATH}`,
      bootstrapSchema: true,
      useBlobSync: blobEnabled,
    };
  }

  return {
    url: "file:./prisma/dev.db",
    bootstrapSchema: false,
    useBlobSync: false,
  };
}

function createBaseClient(config: DatabaseConfig): PrismaClient {
  const adapter = new PrismaLibSql({
    url: config.url,
    authToken: config.authToken,
  });
  return new PrismaClient({ adapter });
}

function getOrCreateBaseClient(config: DatabaseConfig): PrismaClient {
  if (!globalForPrisma.baseClient) {
    globalForPrisma.baseClient = createBaseClient(config);
  }
  return globalForPrisma.baseClient;
}

async function applySqliteSchema(config: DatabaseConfig): Promise<void> {
  if (!config.bootstrapSchema) return;
  const localPath = config.url.replace(/^file:/, "");
  if (localPath && !localPath.startsWith(":")) {
    mkdirSync(dirname(localPath), { recursive: true });
  }
  const client = createClient({
    url: config.url,
    authToken: config.authToken,
  });
  try {
    await client.executeMultiple(SQLITE_BOOTSTRAP_DDL);
  } finally {
    client.close();
  }
}

async function ensureLocalSchema(config: DatabaseConfig): Promise<void> {
  if (globalForPrisma.dbReady || !config.bootstrapSchema) {
    globalForPrisma.dbReady = true;
    return;
  }

  if (!globalForPrisma.dbReadyPromise) {
    globalForPrisma.dbReadyPromise = (async () => {
      try {
        await applySqliteSchema(config);
        globalForPrisma.dbReady = true;
      } catch (err) {
        globalForPrisma.dbReadyPromise = undefined;
        throw err;
      }
    })();
  }

  await globalForPrisma.dbReadyPromise;
}

async function syncDownFromBlob(config: DatabaseConfig): Promise<void> {
  if (!config.useBlobSync) return;
  const now = Date.now();
  if (
    globalForPrisma.lastBlobCheckAt &&
    now - globalForPrisma.lastBlobCheckAt < BLOB_FRESHNESS_WINDOW_MS &&
    globalForPrisma.dbReady
  ) {
    return;
  }

  try {
    const res = await getBlob(BLOB_STATE_KEY, {
      access: "private",
      ifNoneMatch: globalForPrisma.blobEtag,
      useCache: false,
    });
    globalForPrisma.lastBlobCheckAt = Date.now();

    if (!res) {
      await ensureLocalSchema(config);
      return;
    }

    if (res.statusCode === 304) {
      await ensureLocalSchema(config);
      return;
    }

    const bytes = Buffer.from(await new Response(res.stream).arrayBuffer());
    if (bytes.length > 0) {
      if (globalForPrisma.baseClient) {
        await globalForPrisma.baseClient.$disconnect().catch(() => {});
        globalForPrisma.baseClient = undefined;
      }
      const localPath = config.url.replace(/^file:/, "");
      const tempPath = `${localPath}.tmp`;
      mkdirSync(dirname(localPath), { recursive: true });
      writeFileSync(tempPath, bytes);
      renameSync(tempPath, localPath);
      globalForPrisma.dbReady = false;
      globalForPrisma.dbReadyPromise = undefined;
      await ensureLocalSchema(config);
      globalForPrisma.blobEtag = res.blob.etag;
      return;
    }
  } catch (err) {
    console.warn("Vercel Blob sync-down warning:", err);
  }

  await ensureLocalSchema(config);
}

async function syncUpToBlob(config: DatabaseConfig): Promise<void> {
  if (!config.useBlobSync) return;
  const localPath = config.url.replace(/^file:/, "");
  if (!existsSync(localPath)) return;

  try {
    // Reclaim any pending journal pages cleanly before reading raw SQLite bytes
    const client = getOrCreateBaseClient(config);
    await client.$queryRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE);").catch(() => {});

    const bytes = readFileSync(localPath);
    const uploaded = await putBlob(BLOB_STATE_KEY, bytes, {
      access: "private",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/x-sqlite3",
    });
    globalForPrisma.blobEtag = uploaded.etag;
    globalForPrisma.lastBlobCheckAt = 0;
  } catch (err) {
    console.warn("Vercel Blob sync-up warning:", err);
  }
}

function runWithDbLock<T>(config: DatabaseConfig, fn: () => Promise<T>): Promise<T> {
  if (!config.bootstrapSchema && !config.useBlobSync) {
    return fn();
  }
  const previous = globalForPrisma.dbLockChain ?? Promise.resolve();
  const next = previous.then(fn, fn);
  globalForPrisma.dbLockChain = next.catch(() => {});
  return next;
}

function wrapModelDelegate<T extends object>(
  delegateName: string,
  delegate: T,
  config: DatabaseConfig
): T {
  return new Proxy(delegate, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") {
        return value;
      }
      const methodName = String(prop);
      return async (...args: unknown[]) => {
        return runWithDbLock(config, async () => {
          await syncDownFromBlob(config);
          await ensureLocalSchema(config);
          const client = getOrCreateBaseClient(config);
          const liveDelegate = Reflect.get(client, delegateName) as Record<
            string,
            (...params: unknown[]) => Promise<unknown>
          >;
          const result = await liveDelegate[methodName](...args);
          if (MUTATION_METHODS.has(methodName)) {
            await syncUpToBlob(config);
          }
          return result;
        });
      };
    },
  });
}

function createPrismaClient(): PrismaClient {
  const config = resolveDatabaseConfig();
  const initialClient = getOrCreateBaseClient(config);

  if (!config.bootstrapSchema && !config.useBlobSync) {
    return initialClient;
  }

  return new Proxy(initialClient, {
    get(_target, prop) {
      const client = getOrCreateBaseClient(config);
      const value = Reflect.get(client, prop);

      if (prop === "$transaction" && typeof value === "function") {
        return async (...args: unknown[]) => {
          return runWithDbLock(config, async () => {
            await syncDownFromBlob(config);
            await ensureLocalSchema(config);
            const liveClient = getOrCreateBaseClient(config);
            const result = await Reflect.apply(
              liveClient.$transaction,
              liveClient,
              args
            );
            await syncUpToBlob(config);
            return result;
          });
        };
      }

      if (
        (prop === "$queryRaw" ||
          prop === "$queryRawUnsafe" ||
          prop === "$executeRaw" ||
          prop === "$executeRawUnsafe") &&
        typeof value === "function"
      ) {
        return async (...args: unknown[]) => {
          return runWithDbLock(config, async () => {
            await syncDownFromBlob(config);
            await ensureLocalSchema(config);
            const liveClient = getOrCreateBaseClient(config);
            const rawMethod = Reflect.get(liveClient, prop) as (
              ...params: unknown[]
            ) => Promise<unknown>;
            const result = await rawMethod.call(liveClient, ...args);
            if (prop === "$executeRaw" || prop === "$executeRawUnsafe") {
              await syncUpToBlob(config);
            }
            return result;
          });
        };
      }

      if (
        typeof prop === "string" &&
        MODEL_DELEGATES.has(prop) &&
        value &&
        typeof value === "object"
      ) {
        return wrapModelDelegate(prop, value, config);
      }

      if (typeof value === "function") {
        return value.bind(client);
      }
      return value;
    },
  });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
