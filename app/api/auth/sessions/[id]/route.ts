import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { revokeCurrentSession, writeAuditLog } from "@/lib/sessionManager";

const updateSessionSchema = z.object({
  trustedDevice: z.boolean().optional(),
  deviceLabel: z.string().trim().min(1).max(64).optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await readBoundedJson(req, 4 * 1024);
    if (!body.ok) return body.response;
    const parsed = updateSessionSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid session update." }, { status: 400 });
    }

    const updated = await db.session.updateMany({
      where: { id, userId: user.id, revokedAt: null },
      data: parsed.data,
    });
    if (updated.count === 0) {
      return Response.json({ error: "Session not found." }, { status: 404 });
    }

    return Response.json({ updated: true });
  } catch (err) {
    return safeApiError(err, "Failed to update session.", 500);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id } = await params;
  const result = await db.session.updateMany({
    where: { id, userId: user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) {
    return Response.json({ error: "Session not found." }, { status: 404 });
  }

  await db.refreshToken.updateMany({
    where: { sessionId: id, userId: user.id },
    data: { revokedAt: new Date() },
  });

  if (id === user.sid) {
    await revokeCurrentSession();
  }

  await writeAuditLog({
    userId: user.id,
    event: "session_revoked",
    detail: `Revoked session ${id}`,
    req,
  });

  return Response.json({ revoked: true, isCurrent: id === user.sid });
}
