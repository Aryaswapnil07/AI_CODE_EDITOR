import { cookies } from "next/headers";
import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  buildGuestCookieOptions,
  getGuestProjectIds,
  getSessionUser,
  GUEST_COOKIE_NAME,
  scopedProjectListWhere,
  signGuestProjectIds,
} from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(240).optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await connection();
  const { id } = await params;
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);

  const project = await db.project.findFirst({
    where: { AND: [{ id }, scopedProjectListWhere(user, guestIds)] },
    include: {
      _count: { select: { files: true, chats: true } },
    },
  });

  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  return Response.json(
    { project },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  const rl = checkRateLimit(
    req,
    { bucket: "projects-write", limit: 30, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const { id } = await params;
    const guestIds = await getGuestProjectIds();
    const existing = await db.project.findFirst({
      where: { AND: [{ id }, scopedProjectListWhere(user, guestIds)] },
    });

    if (!existing) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    const bodyResult = await readBoundedJson(req, 16 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateProjectSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid project update payload." },
        { status: 400 }
      );
    }

    const project = await db.project.update({
      where: { id: existing.id },
      data: parsed.data,
    });

    return Response.json({ project });
  } catch (err) {
    return safeApiError(err, "Failed to update project.", 500);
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
  const rl = checkRateLimit(
    req,
    { bucket: "projects-write", limit: 30, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const { id } = await params;
    const guestIds = await getGuestProjectIds();
    const existing = await db.project.findFirst({
      where: { AND: [{ id }, scopedProjectListWhere(user, guestIds)] },
    });

    if (!existing) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    await db.project.delete({ where: { id: existing.id } });
    if (guestIds && guestIds.includes(existing.id)) {
      const cookieStore = await cookies();
      const nextToken = await signGuestProjectIds(
        guestIds.filter((gid) => gid !== existing.id)
      );
      cookieStore.set(
        GUEST_COOKIE_NAME,
        nextToken,
        buildGuestCookieOptions(req)
      );
    }
    return Response.json({ deleted: true, id });
  } catch (err) {
    return safeApiError(err, "Failed to delete project.", 500);
  }
}
