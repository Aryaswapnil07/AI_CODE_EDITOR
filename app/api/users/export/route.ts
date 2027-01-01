import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";
import { loadFullAccountData } from "@/lib/userService";

export async function GET(req: Request) {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = checkRateLimit(
    req,
    { bucket: "user-export", limit: 5, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const [account, projects, loginHistory] = await Promise.all([
    loadFullAccountData(user.id),
    db.project.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        description: true,
        template: true,
        createdAt: true,
        updatedAt: true,
        files: {
          select: { path: true, updatedAt: true },
        },
      },
    }),
    db.loginHistory.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        method: true,
        success: true,
        deviceLabel: true,
        suspicious: true,
        createdAt: true,
      },
    }),
  ]);

  if (!account) {
    return Response.json({ error: "Account not found." }, { status: 404 });
  }

  await writeAuditLog({
    userId: user.id,
    event: "data_exported",
    detail: "Downloaded personal account data export",
    req,
  });

  const payload = {
    exportedAt: new Date().toISOString(),
    account,
    projects,
    loginHistory,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="aethercode-export-${user.id}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
