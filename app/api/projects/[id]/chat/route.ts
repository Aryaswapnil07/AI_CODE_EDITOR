import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getGuestProjectIds, getSessionUser, scopedProjectListWhere } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

const appendMessagesSchema = z.object({
  chatId: z.string().max(128).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant", "tool"]),
        content: z.string().max(48_000),
      })
    )
    .min(1)
    .max(50),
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

  let chat = await db.chat.findFirst({
    where: { projectId: auth.project.id },
    orderBy: { createdAt: "asc" },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!chat) {
    chat = await db.chat.create({
      data: { projectId: auth.project.id, title: "Workspace Assistant" },
      include: { messages: true },
    });
  }

  return Response.json(
    { chat },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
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
      { bucket: "chat-persist", limit: 40, windowMs: 60_000 },
      auth.user?.id
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const bodyResult = await readBoundedJson(req, 512 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = appendMessagesSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid chat message payload." },
        { status: 400 }
      );
    }

    let chatId = parsed.data.chatId;
    if (chatId) {
      const chat = await db.chat.findFirst({
        where: { id: chatId, projectId: auth.project.id },
      });
      if (!chat) chatId = undefined;
    }

    if (!chatId) {
      const existing = await db.chat.findFirst({
        where: { projectId: auth.project.id },
        orderBy: { createdAt: "asc" },
      });
      if (existing) {
        chatId = existing.id;
      } else {
        const created = await db.chat.create({
          data: { projectId: auth.project.id, title: "Workspace Assistant" },
        });
        chatId = created.id;
      }
    }

    const createdMessages = await db.$transaction(async (tx) => {
      const inserted = [];
      for (const m of parsed.data.messages) {
        inserted.push(
          await tx.message.create({
            data: {
              chatId: chatId!,
              role: m.role,
              content: m.content,
            },
          })
        );
      }
      return inserted;
    });

    return Response.json({ chatId, messages: createdMessages }, { status: 201 });
  } catch (err) {
    return safeApiError(err, "Failed to save chat messages.", 500);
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
      { bucket: "chat-persist", limit: 20, windowMs: 60_000 },
      auth.user?.id
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const chats = await db.chat.findMany({
      where: { projectId: auth.project.id },
      select: { id: true },
    });

    if (chats.length > 0) {
      await db.message.deleteMany({
        where: { chatId: { in: chats.map((c) => c.id) } },
      });
    }

    return Response.json({ cleared: true });
  } catch (err) {
    return safeApiError(err, "Failed to clear chat history.", 500);
  }
}
