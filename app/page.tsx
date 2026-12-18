import { Suspense } from "react";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { DashboardClient } from "@/components/DashboardClient";
import { getSessionUser, projectOwnershipWhere } from "@/lib/auth";
import { db } from "@/lib/db";

async function DashboardDataLoader() {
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

  return <DashboardClient initialProjects={serialized} initialUser={user} />;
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
