import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const [history, auditLogs, notifications] = await Promise.all([
    db.loginHistory.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        method: true,
        success: true,
        reason: true,
        deviceLabel: true,
        browser: true,
        os: true,
        suspicious: true,
        createdAt: true,
      },
    }),
    db.auditLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        event: true,
        detail: true,
        createdAt: true,
      },
    }),
    db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
    }),
  ]);

  return Response.json(
    {
      loginHistory: history.map((h) => ({
        ...h,
        createdAt: h.createdAt.toISOString(),
      })),
      auditLogs: auditLogs.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
      notifications: notifications.map((n) => ({
        ...n,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
