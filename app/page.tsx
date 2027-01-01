import { Suspense } from "react";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { DashboardClient } from "@/components/DashboardClient";
import {
  getGuestProjectIds,
  getSessionUser,
  scopedProjectListWhere,
} from "@/lib/auth";
import { db } from "@/lib/db";

async function DashboardDataLoader() {
  await connection();
  const [user, guestIds] = await Promise.all([
    getSessionUser(),
    getGuestProjectIds(),
  ]);

  const PAGE_SIZE = 24;
  const rows = await db.project.findMany({
    where: scopedProjectListWhere(user, guestIds),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    include: {
      _count: {
        select: { files: true, chats: true },
      },
    },
  });

  const hasMore = rows.length > PAGE_SIZE;
  const projects = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const nextCursor = hasMore ? projects[projects.length - 1]?.id ?? null : null;

  const serialized = projects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    template: p.template,
    userId: p.userId,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    _count: p._count,
  }));

  return (
    <DashboardClient
      initialProjects={serialized}
      initialUser={user}
      initialNextCursor={nextCursor}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading workspaces...
        </div>
      }
    >
      <DashboardDataLoader />
    </Suspense>
  );
}
