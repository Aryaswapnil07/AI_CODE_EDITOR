import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { db } from "./db";
import { generateOpaqueToken, hashSecretToken } from "./cryptoSecrets";

export const SESSION_COOKIE_NAME = "aethercode_session";
export const REFRESH_COOKIE_NAME = "aethercode_refresh";
export const GUEST_COOKIE_NAME = "aethercode_guest";

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  username?: string | null;
  sid?: string;
  role?: string;
}

interface SessionPayload extends SessionUser {
  exp: number;
}

const globalForAuth = globalThis as unknown as {
  __devAuthSecret?: string;
};

function getSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) {
    if (process.env.NODE_ENV === "production" && configured.length < 32) {
      throw new Error(
        "AUTH_SECRET must be at least 32 characters in production."
      );
    }
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET environment variable is required in production.");
  }

  if (!globalForAuth.__devAuthSecret) {
    globalForAuth.__devAuthSecret = randomBytes(32).toString("hex");
  }
  return globalForAuth.__devAuthSecret;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function signSegment(dataB64: string): string {
  return createHmac("sha256", getSecret()).update(dataB64).digest("base64url");
}

export async function signSessionToken(
  user: SessionUser,
  ttlMs = 1000 * 60 * 60 * 24 * 7
): Promise<string> {
  const payload: SessionPayload = {
    id: user.id,
    email: user.email,
    name: user.name,
    ...(user.username !== undefined ? { username: user.username } : {}),
    ...(user.sid !== undefined ? { sid: user.sid } : {}),
    ...(user.role !== undefined ? { role: user.role } : {}),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString(
    "base64url"
  );
  const sig = signSegment(encoded);
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(
  token: string
): Promise<SessionUser | null> {
  try {
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;

    const expectedSig = signSegment(encoded);
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (
      sigBuf.length !== expectedBuf.length ||
      !timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as Partial<SessionPayload>;

    if (
      typeof payload.id !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.exp !== "number" ||
      payload.exp < Date.now()
    ) {
      return null;
    }

    return {
      id: payload.id,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : null,
      ...(typeof payload.username === "string" ? { username: payload.username } : {}),
      ...(typeof payload.sid === "string" ? { sid: payload.sid } : {}),
      ...(typeof payload.role === "string" ? { role: payload.role } : {}),
    };
  } catch {
    return null;
  }
}

export function newRefreshTokenValue(): { plain: string; hash: string } {
  const plain = generateOpaqueToken(36);
  return { plain, hash: hashSecretToken(`refresh:${plain}`) };
}

export function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

export async function buildSessionCookieOptions(
  req: Request,
  maxAgeSeconds = 60 * 60 * 24 * 7
) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    const verified = await verifySessionToken(token);
    if (!verified) return null;

    // Validate DB-backed session revocation / deletion if sid is present
    if (verified.sid) {
      const dbSession = await db.session.findUnique({
        where: { id: verified.sid },
        select: {
          revokedAt: true,
          expiresAt: true,
          lastActiveAt: true,
          user: {
            select: {
              deletedAt: true,
              email: true,
              name: true,
              username: true,
              role: true,
            },
          },
        },
      });
      if (
        !dbSession ||
        dbSession.revokedAt ||
        dbSession.expiresAt.getTime() < Date.now() ||
        dbSession.user.deletedAt
      ) {
        return null;
      }

      return {
        id: verified.id,
        email: dbSession.user.email,
        name: dbSession.user.name,
        username: dbSession.user.username,
        sid: verified.sid,
        role: dbSession.user.role,
      };
    }

    return verified;
  } catch {
    return null;
  }
}

/**
 * Checks whether a project is accessible to the current session user.
 * Guest projects (userId === null) are accessible to anonymous guests;
 * owned projects are accessible ONLY to their matching userId.
 */
export function canAccessProject(
  projectUserId: string | null,
  sessionUser: SessionUser | null
): boolean {
  if (projectUserId === null) return true;
  if (!sessionUser) return false;
  return projectUserId === sessionUser.id;
}

/**
 * Returns a Prisma `where` clause fragment enforcing project ownership at
 * query time (IDOR defense-in-depth).
 */
export function projectOwnershipWhere(sessionUser: SessionUser | null) {
  return sessionUser
    ? { OR: [{ userId: sessionUser.id }, { userId: null }] }
    : { userId: null };
}

interface GuestCookiePayload {
  ids: string[];
  exp: number;
}

export async function signGuestProjectIds(ids: string[]): Promise<string> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean))).slice(-10);
  const payload: GuestCookiePayload = {
    ids: uniqueIds,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString(
    "base64url"
  );
  return `${encoded}.${signSegment(encoded)}`;
}

export async function verifyGuestProjectIds(
  token: string
): Promise<string[] | null> {
  try {
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;

    const expectedSig = signSegment(encoded);
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (
      sigBuf.length !== expectedBuf.length ||
      !timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as Partial<GuestCookiePayload>;
    if (!Array.isArray(payload.ids) || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp < Date.now()) return null;
    return payload.ids.filter((x): x is string => typeof x === "string");
  } catch {
    return null;
  }
}

export async function getGuestProjectIds(): Promise<string[] | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(GUEST_COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifyGuestProjectIds(token);
  } catch {
    return null;
  }
}

export function buildGuestCookieOptions(req: Request) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
}

/**
 * Per-visitor listing scope so unauthenticated visitors see only their own
 * guest workspaces rather than sharing other visitors' guest workspaces/quota.
 */
export function scopedProjectListWhere(
  sessionUser: SessionUser | null,
  guestProjectIds: string[] | null
) {
  const safeIds = guestProjectIds ?? [];
  if (sessionUser) {
    return safeIds.length > 0
      ? {
          OR: [
            { userId: sessionUser.id },
            { id: { in: safeIds }, userId: null },
          ],
        }
      : { userId: sessionUser.id };
  }
  return { id: { in: safeIds }, userId: null };
}
