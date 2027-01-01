import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import {
  revokeCurrentSession,
  revokeOtherUserSessions,
  writeAuditLog,
} from "@/lib/sessionManager";

export async function GET(req: Request) {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(50, Math.trunc(rawLimit)))
    : 20;
  const cursor = url.searchParams.get("cursor")?.trim() || undefined;

  const rows = await db.session.findMany({
    where: {
      userId: user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: [{ lastActiveAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      deviceLabel: true,
      browser: true,
      os: true,
      trustedDevice: true,
      lastActiveAt: true,
      createdAt: true,
      expiresAt: true,
    },
  });

  const hasMore = rows.length > limit;
  const sessions = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? sessions[sessions.length - 1]?.id ?? null : null;

  return Response.json(
    {
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === user.sid,
        lastActiveAt: s.lastActiveAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
      nextCursor,
      hasMore,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const url = new URL(req.url);
  const includeCurrent = url.searchParams.get("all") === "true";

  if (includeCurrent) {
    await revokeOtherUserSessions(user.id);
    await revokeCurrentSession();
    await writeAuditLog({
      userId: user.id,
      event: "all_sessions_revoked",
      detail: "Signed out from all devices including current device",
      req,
    });
    return Response.json({ revokedAll: true });
  }

  const count = await revokeOtherUserSessions(user.id, user.sid);
  await writeAuditLog({
    userId: user.id,
    event: "other_sessions_revoked",
    detail: `Signed out from ${count} other session(s)`,
    req,
  });

  return Response.json({ revokedOthers: count });
}
