import { db } from "@/lib/db";
import {
  getGuestProjectIds,
  scopedProjectListWhere,
  type SessionUser,
} from "@/lib/auth";

export interface ProfileRecentProject {
  id: string;
  name: string;
  template: string;
  updatedAt: string;
  fileCount: number;
}

export interface ProfileSummaryData {
  user: {
    id: string;
    email: string;
    name: string | null;
    createdAt: string;
  } | null;
  stats: {
    projectCount: number;
    fileCount: number;
    messageCount: number;
    templates: Array<{ template: string; count: number }>;
  };
  recentProjects: ProfileRecentProject[];
}

/**
 * Loads authenticated profile metadata and workspace metrics strictly scoped
 * to the caller's session userId. When unauthenticated, returns guest metrics
 * only for anonymous (userId: null) workspaces.
 */
export async function loadProfileSummary(
  sessionUser: SessionUser | null
): Promise<ProfileSummaryData> {
  if (!sessionUser) {
    const guestIds = await getGuestProjectIds();
    const guestWhere = scopedProjectListWhere(null, guestIds);
    const guestProjects = await db.project.findMany({
      where: guestWhere,
      orderBy: { updatedAt: "desc" },
      take: 5,
      include: {
        _count: { select: { files: true } },
      },
    });
    const guestProjectCount = await db.project.count({
      where: guestWhere,
    });

    return {
      user: null,
      stats: {
        projectCount: guestProjectCount,
        fileCount: guestProjects.reduce((acc, p) => acc + p._count.files, 0),
        messageCount: 0,
        templates: [],
      },
      recentProjects: guestProjects.map((p) => ({
        id: p.id,
        name: p.name,
        template: p.template,
        updatedAt: p.updatedAt.toISOString(),
        fileCount: p._count.files,
      })),
    };
  }

  const [dbUser, projects, fileCount, messageCount] = await Promise.all([
    db.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, email: true, name: true, createdAt: true },
    }),
    db.project.findMany({
      where: { userId: sessionUser.id },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { files: true } } },
    }),
    db.file.count({
      where: { project: { userId: sessionUser.id } },
    }),
    db.message.count({
      where: { chat: { project: { userId: sessionUser.id } } },
    }),
  ]);

  if (!dbUser) {
    return {
      user: null,
      stats: { projectCount: 0, fileCount: 0, messageCount: 0, templates: [] },
      recentProjects: [],
    };
  }

  const templateCounts = new Map<string, number>();
  for (const p of projects) {
    templateCounts.set(p.template, (templateCounts.get(p.template) ?? 0) + 1);
  }

  return {
    user: {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      createdAt: dbUser.createdAt.toISOString(),
    },
    stats: {
      projectCount: projects.length,
      fileCount,
      messageCount,
      templates: Array.from(templateCounts.entries())
        .map(([template, count]) => ({ template, count }))
        .sort((a, b) => b.count - a.count),
    },
    recentProjects: projects.slice(0, 6).map((p) => ({
      id: p.id,
      name: p.name,
      template: p.template,
      updatedAt: p.updatedAt.toISOString(),
      fileCount: p._count.files,
    })),
  };
}
