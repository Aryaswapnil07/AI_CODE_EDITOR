import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { IDEWorkspace } from "@/components/IDEWorkspace";
import {
  getGuestProjectIds,
  getSessionUser,
  scopedProjectListWhere,
} from "@/lib/auth";
import { db } from "@/lib/db";

async function ProjectIdeLoader({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  await connection();
  const { projectId } = await params;
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);

  const project = await db.project.findFirst({
    where: { AND: [{ id: projectId }, scopedProjectListWhere(user, guestIds)] },
    include: {
      files: {
        orderBy: { path: "asc" },
        select: { path: true, content: true },
      },
      chats: {
        orderBy: { createdAt: "asc" },
        take: 1,
        include: {
          messages: {
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (!project) {
    notFound();
  }

  const chat = project.chats[0] ?? null;

  return (
    <IDEWorkspace
      project={{
        id: project.id,
        name: project.name,
        template: project.template,
        files: project.files,
        chatId: chat?.id ?? null,
        messages: (chat?.messages ?? []).map((m) => ({
          id: m.id,
          role: m.role as "user" | "assistant" | "tool",
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        })),
      }}
    />
  );
}

export default function IdeProjectPage(props: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh w-screen items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading IDE workspace...
        </div>
      }
    >
      <ProjectIdeLoader params={props.params} />
    </Suspense>
  );
}
