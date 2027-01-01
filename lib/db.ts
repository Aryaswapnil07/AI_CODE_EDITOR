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
const BLOB_UPLOAD_SHIELD_MS = 3000;

const SQLITE_BOOTSTRAP_DDL = `
PRAGMA journal_mode = DELETE;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL,
  "username" TEXT,
  "previousUsername" TEXT,
  "name" TEXT,
  "passwordHash" TEXT,
  "emailVerifiedAt" DATETIME,
  "role" TEXT NOT NULL DEFAULT 'developer',
  "passwordUpdatedAt" DATETIME,
  "deletedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "UserProfile" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE,
  "displayName" TEXT,
  "avatarUrl" TEXT,
  "bio" TEXT NOT NULL DEFAULT '',
  "location" TEXT NOT NULL DEFAULT '',
  "websiteUrl" TEXT NOT NULL DEFAULT '',
  "portfolioUrl" TEXT NOT NULL DEFAULT '',
  "githubUrl" TEXT NOT NULL DEFAULT '',
  "linkedinUrl" TEXT NOT NULL DEFAULT '',
  "otherSocialUrl" TEXT NOT NULL DEFAULT '',
  "developerRole" TEXT NOT NULL DEFAULT 'Full-stack developer',
  "experienceLevel" TEXT NOT NULL DEFAULT 'Intermediate',
  "languages" TEXT NOT NULL DEFAULT '[]',
  "frameworks" TEXT NOT NULL DEFAULT '[]',
  "technologies" TEXT NOT NULL DEFAULT '[]',
  "skills" TEXT NOT NULL DEFAULT '[]',
  "favouriteLanguage" TEXT NOT NULL DEFAULT 'TypeScript',
  "preferredEnv" TEXT NOT NULL DEFAULT 'Browser WebContainer',
  "intro" TEXT NOT NULL DEFAULT '',
  "visibility" TEXT NOT NULL DEFAULT 'public',
  "showEmail" INTEGER NOT NULL DEFAULT 0,
  "showActivity" INTEGER NOT NULL DEFAULT 1,
  "showProjects" INTEGER NOT NULL DEFAULT 1,
  "onboardingCompleted" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "UserPreferences" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE,
  "theme" TEXT NOT NULL DEFAULT 'dark',
  "fontFamily" TEXT NOT NULL DEFAULT 'Geist Mono',
  "fontSize" INTEGER NOT NULL DEFAULT 14,
  "fontWeight" TEXT NOT NULL DEFAULT '400',
  "lineHeight" INTEGER NOT NULL DEFAULT 20,
  "tabSize" INTEGER NOT NULL DEFAULT 2,
  "wordWrap" INTEGER NOT NULL DEFAULT 1,
  "minimap" INTEGER NOT NULL DEFAULT 0,
  "lineNumbers" INTEGER NOT NULL DEFAULT 1,
  "bracketPairColorization" INTEGER NOT NULL DEFAULT 1,
  "autoSave" INTEGER NOT NULL DEFAULT 1,
  "formatOnSave" INTEGER NOT NULL DEFAULT 0,
  "autoClosingBrackets" INTEGER NOT NULL DEFAULT 1,
  "autoClosingQuotes" INTEGER NOT NULL DEFAULT 1,
  "intellisense" INTEGER NOT NULL DEFAULT 1,
  "defaultWorkspace" TEXT NOT NULL DEFAULT 'Personal',
  "defaultLanguage" TEXT NOT NULL DEFAULT 'typescript',
  "defaultTemplate" TEXT NOT NULL DEFAULT 'react-vite',
  "defaultShell" TEXT NOT NULL DEFAULT 'jsh',
  "editorLayout" TEXT NOT NULL DEFAULT 'standard',
  "sidebarPosition" TEXT NOT NULL DEFAULT 'left',
  "panelPosition" TEXT NOT NULL DEFAULT 'bottom',
  "terminalVisible" INTEGER NOT NULL DEFAULT 1,
  "previewVisible" INTEGER NOT NULL DEFAULT 1,
  "defaultAiProvider" TEXT NOT NULL DEFAULT 'ollama',
  "defaultAiModel" TEXT NOT NULL DEFAULT 'qwen2.5-coder:3b',
  "aiEnabled" INTEGER NOT NULL DEFAULT 1,
  "aiResponseStyle" TEXT NOT NULL DEFAULT 'concise',
  "codeExplanation" INTEGER NOT NULL DEFAULT 1,
  "autoDebugging" INTEGER NOT NULL DEFAULT 1,
  "codeCompletion" INTEGER NOT NULL DEFAULT 1,
  "saveChatHistory" INTEGER NOT NULL DEFAULT 1,
  "contextAware" INTEGER NOT NULL DEFAULT 1,
  "notifySecurityAlerts" INTEGER NOT NULL DEFAULT 1,
  "notifyLoginAlerts" INTEGER NOT NULL DEFAULT 1,
  "notifyProductUpdates" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "OAuthAccount" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerAccountId" TEXT NOT NULL,
  "email" TEXT,
  "displayName" TEXT,
  "avatarUrl" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OAuthAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "deviceLabel" TEXT NOT NULL DEFAULT 'Unknown device',
  "browser" TEXT NOT NULL DEFAULT 'Browser',
  "os" TEXT NOT NULL DEFAULT 'Unknown OS',
  "ipHash" TEXT NOT NULL DEFAULT '',
  "userAgent" TEXT NOT NULL DEFAULT '',
  "trustedDevice" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" DATETIME NOT NULL,
  "lastActiveAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "RefreshToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "familyId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" DATETIME NOT NULL,
  "usedAt" DATETIME,
  "revokedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Passkey" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "credentialId" TEXT NOT NULL UNIQUE,
  "publicKey" TEXT NOT NULL,
  "algorithm" INTEGER NOT NULL DEFAULT -7,
  "counter" INTEGER NOT NULL DEFAULT 0,
  "transports" TEXT NOT NULL DEFAULT '[]',
  "deviceName" TEXT NOT NULL DEFAULT 'Passkey',
  "backedUp" INTEGER NOT NULL DEFAULT 0,
  "lastUsedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Passkey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "TwoFactorSetting" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE,
  "enabled" INTEGER NOT NULL DEFAULT 0,
  "totpSecretEncrypted" TEXT,
  "emailOtpEnabled" INTEGER NOT NULL DEFAULT 0,
  "verifiedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TwoFactorSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "RecoveryCode" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "usedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "AuthToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT,
  "email" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "meta" TEXT NOT NULL DEFAULT '{}',
  "expiresAt" DATETIME NOT NULL,
  "usedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PasswordHistory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "LoginHistory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT,
  "email" TEXT NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'password',
  "success" INTEGER NOT NULL,
  "reason" TEXT NOT NULL DEFAULT '',
  "deviceLabel" TEXT NOT NULL DEFAULT 'Unknown device',
  "browser" TEXT NOT NULL DEFAULT 'Browser',
  "os" TEXT NOT NULL DEFAULT 'Unknown OS',
  "ipHash" TEXT NOT NULL DEFAULT '',
  "suspicious" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Notification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'security',
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "readAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Subscription" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE,
  "plan" TEXT NOT NULL DEFAULT 'free',
  "status" TEXT NOT NULL DEFAULT 'active',
  "billingInterval" TEXT NOT NULL DEFAULT 'monthly',
  "currentPeriodEnd" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "detail" TEXT NOT NULL DEFAULT '',
  "ipHash" TEXT NOT NULL DEFAULT '',
  "userAgent" TEXT NOT NULL DEFAULT '',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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

CREATE TABLE IF NOT EXISTS "AnalyticsEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT,
  "event" TEXT NOT NULL,
  "meta" TEXT NOT NULL DEFAULT '{}',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "OAuthAccount_provider_providerAccountId_key" ON "OAuthAccount"("provider", "providerAccountId");
CREATE INDEX IF NOT EXISTS "OAuthAccount_userId_idx" ON "OAuthAccount"("userId");
CREATE INDEX IF NOT EXISTS "Session_userId_revokedAt_idx" ON "Session"("userId", "revokedAt");
CREATE INDEX IF NOT EXISTS "RefreshToken_sessionId_idx" ON "RefreshToken"("sessionId");
CREATE INDEX IF NOT EXISTS "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");
CREATE INDEX IF NOT EXISTS "Passkey_userId_idx" ON "Passkey"("userId");
CREATE INDEX IF NOT EXISTS "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");
CREATE INDEX IF NOT EXISTS "AuthToken_email_type_idx" ON "AuthToken"("email", "type");
CREATE INDEX IF NOT EXISTS "PasswordHistory_userId_createdAt_idx" ON "PasswordHistory"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginHistory_userId_createdAt_idx" ON "LoginHistory"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginHistory_email_createdAt_idx" ON "LoginHistory"("email", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Project_userId_idx" ON "Project"("userId");
CREATE INDEX IF NOT EXISTS "Project_userId_updatedAt_idx" ON "Project"("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "Session_expiresAt_idx" ON "Session"("expiresAt");
CREATE INDEX IF NOT EXISTS "AuthToken_expiresAt_idx" ON "AuthToken"("expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS "File_projectId_path_key" ON "File"("projectId", "path");
CREATE INDEX IF NOT EXISTS "Message_chatId_createdAt_idx" ON "Message"("chatId", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_event_createdAt_idx" ON "AnalyticsEvent"("event", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_userId_createdAt_idx" ON "AnalyticsEvent"("userId", "createdAt");
`;

const USER_COLUMN_MIGRATIONS: Array<{ name: string; sql: string }> = [
  { name: "username", sql: 'ALTER TABLE "User" ADD COLUMN "username" TEXT;' },
  {
    name: "previousUsername",
    sql: 'ALTER TABLE "User" ADD COLUMN "previousUsername" TEXT;',
  },
  {
    name: "emailVerifiedAt",
    sql: 'ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" DATETIME;',
  },
  {
    name: "role",
    sql: `ALTER TABLE "User" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'developer';`,
  },
  {
    name: "passwordUpdatedAt",
    sql: 'ALTER TABLE "User" ADD COLUMN "passwordUpdatedAt" DATETIME;',
  },
  { name: "deletedAt", sql: 'ALTER TABLE "User" ADD COLUMN "deletedAt" DATETIME;' },
  { name: "updatedAt", sql: 'ALTER TABLE "User" ADD COLUMN "updatedAt" DATETIME;' },
];

const MODEL_DELEGATES = new Set([
  "user",
  "userProfile",
  "userPreferences",
  "oAuthAccount",
  "session",
  "refreshToken",
  "passkey",
  "twoFactorSetting",
  "recoveryCode",
  "authToken",
  "passwordHistory",
  "loginHistory",
  "notification",
  "subscription",
  "auditLog",
  "project",
  "file",
  "chat",
  "message",
  "analyticsEvent",
]);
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
  lastBlobUploadAt?: number;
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
    const colsRes = await client.execute('PRAGMA table_info("User");');
    const existingCols = new Set(
      colsRes.rows.map((r) => String(r.name ?? ""))
    );
    for (const col of USER_COLUMN_MIGRATIONS) {
      if (!existingCols.has(col.name)) {
        await client.execute(col.sql);
      }
    }
    await client.executeMultiple(`
      CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
      CREATE INDEX IF NOT EXISTS "User_previousUsername_idx" ON "User"("previousUsername");
    `);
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
    globalForPrisma.lastBlobUploadAt &&
    now - globalForPrisma.lastBlobUploadAt < BLOB_UPLOAD_SHIELD_MS &&
    globalForPrisma.dbReady
  ) {
    return;
  }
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

    if (res.statusCode === 304 || res.blob.etag === globalForPrisma.blobEtag) {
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
    const now = Date.now();
    globalForPrisma.lastBlobCheckAt = now;
    globalForPrisma.lastBlobUploadAt = now;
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
