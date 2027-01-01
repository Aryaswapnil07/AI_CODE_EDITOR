import { cookies } from "next/headers";
import { connection } from "next/server";
import { z } from "zod";
import { recordAnalyticsEvent } from "@/lib/analytics";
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
import { getTemplateById, isSupportedTemplateId } from "@/lib/templates";

const MAX_GUEST_PROJECTS = 2;

const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(80),
  description: z.string().trim().max(240).optional(),
  template: z
    .string()
    .trim()
    .refine(isSupportedTemplateId, "Unsupported project template")
    .default("react-vite"),
});

export async function GET(req: Request) {
  await connection();
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);

  const url = new URL(req.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "24");
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(50, Math.trunc(rawLimit)))
    : 24;
  const cursor = url.searchParams.get("cursor")?.trim() || undefined;

  const rows = await db.project.findMany({
    where: scopedProjectListWhere(user, guestIds),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      _count: {
        select: { files: true, chats: true },
      },
    },
  });

  const hasMore = rows.length > limit;
  const projects = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? projects[projects.length - 1]?.id ?? null : null;

  return Response.json(
    { projects, nextCursor, hasMore },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);
  const rl = checkRateLimit(
    req,
    { bucket: "projects-write", limit: 20, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    let activeGuestIds: string[] = [];

    if (!user) {
      if (guestIds && guestIds.length > 0) {
        const existingGuest = await db.project.findMany({
          where: { id: { in: guestIds }, userId: null },
          select: { id: true },
        });
        activeGuestIds = existingGuest.map((p) => p.id);
      } else if (guestIds === null) {
        const ipCap = checkRateLimit(req, {
          bucket: "guest-create-ip",
          limit: MAX_GUEST_PROJECTS,
          windowMs: 60 * 60 * 1000,
        });
        if (!ipCap.allowed) {
          return Response.json(
            {
              error:
                "Guest limit reached: you can create up to 2 IDE workspaces without signing in. Login or register for more IDEs.",
              code: "GUEST_LIMIT_REACHED",
              limit: MAX_GUEST_PROJECTS,
            },
            { status: 403, headers: { "Cache-Control": "no-store" } }
          );
        }
      }

      if (activeGuestIds.length >= MAX_GUEST_PROJECTS) {
        return Response.json(
          {
            error:
              "Guest limit reached: you can create up to 2 IDE workspaces without signing in. Login or register for more IDEs.",
            code: "GUEST_LIMIT_REACHED",
            limit: MAX_GUEST_PROJECTS,
          },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const bodyResult = await readBoundedJson(req, 16 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = createProjectSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid project payload." },
        { status: 400 }
      );
    }

    const template = getTemplateById(parsed.data.template);

    const project = await db.project.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? template.description,
        template: template.id,
        userId: user?.id ?? null,
        files: {
          create: template.files.map((f) => ({
            path: f.path,
            content: f.content,
          })),
        },
        chats: {
          create: {
            title: "Workspace Assistant",
          },
        },
      },
      include: {
        _count: {
          select: { files: true, chats: true },
        },
      },
    });

    if (!user) {
      const cookieStore = await cookies();
      const nextToken = await signGuestProjectIds([
        ...activeGuestIds,
        project.id,
      ]);
      cookieStore.set(
        GUEST_COOKIE_NAME,
        nextToken,
        buildGuestCookieOptions(req)
      );
    }

    await recordAnalyticsEvent({
      userId: user?.id ?? null,
      event: "workspace_created",
      meta: { template: template.id, guest: !user },
    });

    return Response.json(
      { project },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to create project.", 500);
  }
}
