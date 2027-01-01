import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getGuestProjectIds, getSessionUser, scopedProjectListWhere } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import {
  assertSafeProjectPath,
  normalizeProjectPath,
  PathGuardError,
  shouldSkipSnapshotPath,
} from "@/lib/pathGuard";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

const upsertFilesSchema = z.object({
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(300),
        content: z.string().max(250_000),
      })
    )
    .min(1)
    .max(200),
});

const renamePathSchema = z.object({
  oldPath: z.string().min(1).max(300),
  newPath: z.string().min(1).max(300),
  isFolder: z.boolean().default(false),
});

const deletePathSchema = z.object({
  path: z.string().min(1).max(300),
  isFolder: z.boolean().default(false),
});

async function loadAuthorizedProject(projectId: string) {
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);
  const project = await db.project.findFirst({
    where: { AND: [{ id: projectId }, scopedProjectListWhere(user, guestIds)] },
  });
  if (!project) {
    return {
      user,
      error: Response.json({ error: "Project not found" }, { status: 404 }),
    };
  }
  return { user, project };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await connection();
  const { id } = await params;
  const auth = await loadAuthorizedProject(id);
  if ("error" in auth && auth.error) return auth.error;

  const files = await db.file.findMany({
    where: { projectId: auth.project.id },
    orderBy: { path: "asc" },
    select: { id: true, path: true, content: true, updatedAt: true },
  });

  return Response.json(
    { files },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const auth = await loadAuthorizedProject(id);
    if ("error" in auth && auth.error) return auth.error;

    const rl = checkRateLimit(
      req,
      { bucket: "files-write", limit: 60, windowMs: 60_000 },
      auth.user?.id
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const bodyResult = await readBoundedJson(req, 1024 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = upsertFilesSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid files payload." },
        { status: 400 }
      );
    }

    const sanitized = parsed.data.files
      .map((f) => ({
        path: assertSafeProjectPath(f.path),
        content: f.content,
      }))
      .filter((f) => !shouldSkipSnapshotPath(f.path));

    await db.$transaction(async (tx) => {
      for (const file of sanitized) {
        await tx.file.upsert({
          where: {
            projectId_path: { projectId: auth.project.id, path: file.path },
          },
          update: { content: file.content },
          create: {
            projectId: auth.project.id,
            path: file.path,
            content: file.content,
          },
        });
      }
      await tx.project.update({
        where: { id: auth.project.id },
        data: { updatedAt: new Date() },
      });
    });

    return Response.json({ saved: sanitized.length });
  } catch (err) {
    if (err instanceof PathGuardError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    return safeApiError(err, "Failed to save files.", 500);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const auth = await loadAuthorizedProject(id);
    if ("error" in auth && auth.error) return auth.error;

    const rl = checkRateLimit(
      req,
      { bucket: "files-write", limit: 60, windowMs: 60_000 },
      auth.user?.id
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const bodyResult = await readBoundedJson(req, 32 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = renamePathSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid rename payload." },
        { status: 400 }
      );
    }

    const oldPath = assertSafeProjectPath(parsed.data.oldPath);
    const newPath = assertSafeProjectPath(parsed.data.newPath);

    if (!parsed.data.isFolder) {
      const existing = await db.file.findUnique({
        where: {
          projectId_path: { projectId: auth.project.id, path: oldPath },
        },
      });
      if (!existing) {
        return Response.json({ error: "File not found" }, { status: 404 });
      }
      await db.file.update({
        where: { id: existing.id },
        data: { path: newPath },
      });
      return Response.json({ renamed: 1 });
    }

    const children = await db.file.findMany({
      where: {
        projectId: auth.project.id,
        path: { startsWith: `${oldPath}/` },
      },
    });

    await db.$transaction(async (tx) => {
      for (const file of children) {
        await tx.file.update({
          where: { id: file.id },
          data: {
            path: `${newPath}${file.path.slice(oldPath.length)}`,
          },
        });
      }
    });

    return Response.json({ renamed: children.length });
  } catch (err) {
    if (err instanceof PathGuardError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    return safeApiError(err, "Failed to rename path.", 500);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const auth = await loadAuthorizedProject(id);
    if ("error" in auth && auth.error) return auth.error;

    const rl = checkRateLimit(
      req,
      { bucket: "files-write", limit: 60, windowMs: 60_000 },
      auth.user?.id
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const bodyResult = await readBoundedJson(req, 16 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = deletePathSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid delete payload." },
        { status: 400 }
      );
    }

    const target = normalizeProjectPath(parsed.data.path);
    if (!target) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    if (!parsed.data.isFolder) {
      const result = await db.file.deleteMany({
        where: { projectId: auth.project.id, path: target },
      });
      return Response.json({ deleted: result.count });
    }

    const result = await db.file.deleteMany({
      where: {
        projectId: auth.project.id,
        OR: [{ path: target }, { path: { startsWith: `${target}/` } }],
      },
    });

    return Response.json({ deleted: result.count });
  } catch (err) {
    return safeApiError(err, "Failed to delete path.", 500);
  }
}
