import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser, projectOwnershipWhere } from "@/lib/auth";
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

export async function GET() {
  await connection();
  const user = await getSessionUser();

  const projects = await db.project.findMany({
    where: projectOwnershipWhere(user),
    orderBy: { updatedAt: "desc" },
    include: {
      _count: {
        select: { files: true, chats: true },
      },
    },
  });

  return Response.json({ projects });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  const rl = checkRateLimit(
    req,
    { bucket: "projects-write", limit: 20, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    if (!user) {
      const guestProjectCount = await db.project.count({
        where: { userId: null },
      });
      if (guestProjectCount >= MAX_GUEST_PROJECTS) {
        return Response.json(
          {
            error:
              "Guest limit reached: you can create up to 2 IDE workspaces without signing in. Login or register for more IDEs.",
            code: "GUEST_LIMIT_REACHED",
            limit: MAX_GUEST_PROJECTS,
          },
          { status: 403 }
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

    return Response.json({ project }, { status: 201 });
  } catch (err) {
    return safeApiError(err, "Failed to create project.", 500);
  }
}
