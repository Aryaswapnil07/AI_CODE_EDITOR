import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import {
  buildSessionCookieOptions,
  newRefreshTokenValue,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
  type SessionUser,
} from "./auth";
import {
  generateOpaqueToken,
  hashSecretToken,
  parseDeviceInfo,
} from "./cryptoSecrets";
import { db } from "./db";
import { sendTransactionalEmail } from "./mailer";

const ACCESS_TTL_MS = 1000 * 60 * 60 * 24; // 24h rolling access window backed by DB session
const SHORT_REFRESH_DAYS = 7;
const REMEMBER_REFRESH_DAYS = 30;

export async function ensureUserBootstrapRecords(
  userId: string,
  opts?: { displayName?: string | null; avatarUrl?: string | null }
): Promise<void> {
  const existing = await db.user.findUnique({
    where: { id: userId },
    select: {
      profile: { select: { id: true } },
      preferences: { select: { id: true } },
      subscription: { select: { id: true } },
    },
  });
  if (!existing) return;
  if (existing.profile && existing.preferences && existing.subscription) {
    return;
  }

  await db.$transaction(async (tx) => {
    if (!existing.profile) {
      await tx.userProfile.create({
        data: {
          userId,
          displayName: opts?.displayName ?? null,
          avatarUrl: opts?.avatarUrl ?? null,
        },
      });
    }
    if (!existing.preferences) {
      await tx.userPreferences.create({ data: { userId } });
    }
    if (!existing.subscription) {
      await tx.subscription.create({
        data: { userId, plan: "free", status: "active" },
      });
    }
  });
}

export async function writeAuditLog(params: {
  userId: string;
  event: string;
  detail?: string;
  req?: Request;
}): Promise<void> {
  const device = params.req ? parseDeviceInfo(params.req) : null;
  await db.auditLog
    .create({
      data: {
        userId: params.userId,
        event: params.event,
        detail: (params.detail ?? "").slice(0, 300),
        ipHash: device?.ipHash ?? "",
        userAgent: device?.userAgent ?? "",
      },
    })
    .catch(() => {});
}

export async function isBruteForceBlocked(
  email: string,
  ipHash: string
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const cutoff = new Date(Date.now() - 15 * 60_000);
  const recentFailures = await db.loginHistory.count({
    where: {
      email: email.toLowerCase().trim(),
      ipHash,
      success: false,
      createdAt: { gte: cutoff },
    },
  });
  if (recentFailures >= 5) {
    return { blocked: true, retryAfterSeconds: 300 };
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

export async function recordLoginAttempt(params: {
  req: Request;
  userId?: string | null;
  email: string;
  method: string;
  success: boolean;
  reason?: string;
}): Promise<{ suspicious: boolean }> {
  const device = parseDeviceInfo(params.req);
  let suspicious = false;

  if (params.success && params.userId) {
    const known = await db.loginHistory.findFirst({
      where: {
        userId: params.userId,
        success: true,
        browser: device.browser,
        os: device.os,
        ipHash: device.ipHash,
      },
      select: { id: true },
    });
    const anyPrior = await db.loginHistory.findFirst({
      where: { userId: params.userId, success: true },
      select: { id: true },
    });
    suspicious = Boolean(anyPrior && !known);
  }

  await db.loginHistory
    .create({
      data: {
        userId: params.userId ?? null,
        email: params.email.toLowerCase().trim(),
        method: params.method,
        success: params.success,
        reason: (params.reason ?? "").slice(0, 200),
        deviceLabel: device.deviceLabel,
        browser: device.browser,
        os: device.os,
        ipHash: device.ipHash,
        suspicious,
      },
    })
    .catch(() => {});

  if (suspicious && params.userId) {
    await db.notification
      .create({
        data: {
          userId: params.userId,
          type: "security",
          title: "New device sign-in detected",
          message: `Signed in via ${params.method} from ${device.deviceLabel}. Review active sessions if this wasn't you.`,
        },
      })
      .catch(() => {});

    const prefs = await db.userPreferences.findUnique({
      where: { userId: params.userId },
      select: { notifyLoginAlerts: true },
    });
    if (prefs?.notifyLoginAlerts !== false) {
      await sendTransactionalEmail({
        to: params.email,
        subject: "New login to your AetherCode account",
        text: `A sign-in using ${params.method} was detected from ${device.deviceLabel}. If this was not you, revoke your sessions in Security Settings.`,
        html: `<p>A sign-in using <strong>${params.method}</strong> was detected from <strong>${device.deviceLabel}</strong>.</p><p>If this was not you, revoke your active sessions immediately in Security Settings.</p>`,
      }).catch(() => {});
    }
  }

  return { suspicious };
}

export async function issueUserSession(params: {
  req: Request;
  user: {
    id: string;
    email: string;
    name: string | null;
    username?: string | null;
    role?: string;
  };
  rememberDevice?: boolean;
  method?: string;
}): Promise<{ sessionUser: SessionUser; sessionId: string }> {
  const device = parseDeviceInfo(params.req);
  const days = params.rememberDevice ? REMEMBER_REFRESH_DAYS : SHORT_REFRESH_DAYS;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const sessionTokenSeed = generateOpaqueToken(24);
  const familyId = randomUUID();
  const refresh = newRefreshTokenValue();

  const dbSession = await db.session.create({
    data: {
      userId: params.user.id,
      tokenHash: hashSecretToken(`sid:${sessionTokenSeed}`),
      deviceLabel: device.deviceLabel,
      browser: device.browser,
      os: device.os,
      ipHash: device.ipHash,
      userAgent: device.userAgent,
      trustedDevice: Boolean(params.rememberDevice),
      expiresAt,
      refreshTokens: {
        create: {
          userId: params.user.id,
          familyId,
          tokenHash: refresh.hash,
          expiresAt,
        },
      },
    },
  });

  const sessionUser: SessionUser = {
    id: params.user.id,
    email: params.user.email,
    name: params.user.name,
    username: params.user.username ?? null,
    sid: dbSession.id,
    role: params.user.role ?? "developer",
  };

  const accessToken = await signSessionToken(sessionUser, ACCESS_TTL_MS);
  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_COOKIE_NAME,
    accessToken,
    await buildSessionCookieOptions(params.req, Math.floor(ACCESS_TTL_MS / 1000))
  );
  cookieStore.set(
    REFRESH_COOKIE_NAME,
    refresh.plain,
    await buildSessionCookieOptions(params.req, days * 24 * 60 * 60)
  );

  await recordLoginAttempt({
    req: params.req,
    userId: params.user.id,
    email: params.user.email,
    method: params.method ?? "password",
    success: true,
  });

  return { sessionUser, sessionId: dbSession.id };
}

export async function rotateRefreshToken(
  req: Request
): Promise<{ user: SessionUser } | null> {
  const cookieStore = await cookies();
  const plainRefresh = cookieStore.get(REFRESH_COOKIE_NAME)?.value;
  if (!plainRefresh) return null;

  const hash = hashSecretToken(`refresh:${plainRefresh}`);
  const existing = await db.refreshToken.findUnique({
    where: { tokenHash: hash },
    include: {
      session: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          username: true,
          role: true,
          deletedAt: true,
        },
      },
    },
  });

  if (!existing || existing.user.deletedAt) return null;

  // Detect refresh-token reuse attack -> revoke whole token family + session
  if (existing.usedAt || existing.revokedAt || existing.session.revokedAt) {
    await db.refreshToken.updateMany({
      where: { familyId: existing.familyId },
      data: { revokedAt: new Date() },
    });
    await db.session.update({
      where: { id: existing.sessionId },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog({
      userId: existing.userId,
      event: "refresh_token_reuse_detected",
      detail: "Revoked session family due to potential token replay.",
      req,
    });
    return null;
  }

  if (existing.expiresAt.getTime() < Date.now()) {
    return null;
  }

  const nextRefresh = newRefreshTokenValue();
  const remainingSec = Math.max(
    60,
    Math.floor((existing.session.expiresAt.getTime() - Date.now()) / 1000)
  );

  await db.$transaction(async (tx) => {
    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { usedAt: new Date() },
    });
    await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        sessionId: existing.sessionId,
        familyId: existing.familyId,
        tokenHash: nextRefresh.hash,
        expiresAt: existing.session.expiresAt,
      },
    });
    await tx.session.update({
      where: { id: existing.sessionId },
      data: { lastActiveAt: new Date() },
    });
  });

  const sessionUser: SessionUser = {
    id: existing.user.id,
    email: existing.user.email,
    name: existing.user.name,
    username: existing.user.username,
    sid: existing.sessionId,
    role: existing.user.role,
  };

  const accessToken = await signSessionToken(sessionUser, ACCESS_TTL_MS);
  cookieStore.set(
    SESSION_COOKIE_NAME,
    accessToken,
    await buildSessionCookieOptions(req, Math.floor(ACCESS_TTL_MS / 1000))
  );
  cookieStore.set(
    REFRESH_COOKIE_NAME,
    nextRefresh.plain,
    await buildSessionCookieOptions(req, remainingSec)
  );

  return { user: sessionUser };
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const refreshPlain = cookieStore.get(REFRESH_COOKIE_NAME)?.value;
  if (refreshPlain) {
    const hash = hashSecretToken(`refresh:${refreshPlain}`);
    const row = await db.refreshToken
      .findUnique({
        where: { tokenHash: hash },
        select: { sessionId: true, familyId: true },
      })
      .catch(() => null);
    if (row) {
      await db.session
        .update({
          where: { id: row.sessionId },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
      await db.refreshToken
        .updateMany({
          where: { familyId: row.familyId },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
    }
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(REFRESH_COOKIE_NAME);
}

export async function revokeOtherUserSessions(
  userId: string,
  keepSessionId?: string
): Promise<number> {
  const where = keepSessionId
    ? { userId, id: { not: keepSessionId }, revokedAt: null }
    : { userId, revokedAt: null };
  const result = await db.session.updateMany({
    where,
    data: { revokedAt: new Date() },
  });
  await db.refreshToken.updateMany({
    where: keepSessionId
      ? { userId, sessionId: { not: keepSessionId }, revokedAt: null }
      : { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}
