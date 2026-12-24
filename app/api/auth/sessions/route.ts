import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import {
  revokeCurrentSession,
  revokeOtherUserSessions,
  writeAuditLog,
} from "@/lib/sessionManager";

export async function GET() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const sessions = await db.session.findMany({
    where: {
      userId: user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { lastActiveAt: "desc" },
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

  return Response.json(
    {
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === user.sid,
        lastActiveAt: s.lastActiveAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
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
