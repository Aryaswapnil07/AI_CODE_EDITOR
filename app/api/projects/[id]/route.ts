import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser, projectOwnershipWhere } from "@/lib/auth";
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
  const user = await getSessionUser();

  const project = await db.project.findFirst({
    where: { AND: [{ id }, projectOwnershipWhere(user)] },
    include: {
      _count: { select: { files: true, chats: true } },
    },
  });

  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  return Response.json({ project });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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
    const existing = await db.project.findFirst({
      where: { AND: [{ id }, projectOwnershipWhere(user)] },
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
    const existing = await db.project.findFirst({
      where: { AND: [{ id }, projectOwnershipWhere(user)] },
    });

    if (!existing) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    await db.project.delete({ where: { id: existing.id } });
    return Response.json({ deleted: true, id });
  } catch (err) {
    return safeApiError(err, "Failed to delete project.", 500);
  }
}
