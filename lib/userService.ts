import { db } from "@/lib/db";
import { isEmailDeliveryConfigured } from "@/lib/mailer";
import { listOAuthProvidersStatus } from "@/lib/oauth";

export interface DerivedDeveloperStats {
  totalProjects: number;
  totalFiles: number;
  totalCodingSessions: number;
  totalLinesOfCode: number;
  totalAiInteractions: number;
  mostUsedLanguages: Array<{ language: string; files: number }>;
  lastActiveAt: string | null;
  accountCreatedAt: string;
}

const EXT_TO_LANG: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  py: "Python",
  java: "Java",
  c: "C",
  h: "C",
  cpp: "C++",
  css: "CSS",
  html: "HTML",
  json: "JSON",
  md: "Markdown",
  sql: "SQL",
};

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export async function deriveDeveloperStats(
  userId: string,
  accountCreatedAt: Date
): Promise<DerivedDeveloperStats> {
  const [projects, files, aiMessages, sessionCount] = await Promise.all([
    db.project.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: { id: true, updatedAt: true },
    }),
    db.file.findMany({
      where: { project: { userId } },
      select: { path: true, content: true, updatedAt: true },
    }),
    db.message.count({
      where: { chat: { project: { userId } }, role: "user" },
    }),
    db.session.count({ where: { userId } }),
  ]);

  let totalLinesOfCode = 0;
  const langCounts = new Map<string, number>();
  let latestMs = projects[0]?.updatedAt.getTime() ?? 0;

  for (const f of files) {
    if (f.content) {
      totalLinesOfCode += f.content.split(/\r?\n/).length;
    }
    const ext = f.path.split(".").pop()?.toLowerCase() ?? "";
    const lang = EXT_TO_LANG[ext];
    if (lang) {
      langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
    }
    const ms = f.updatedAt.getTime();
    if (ms > latestMs) latestMs = ms;
  }

  const mostUsedLanguages = Array.from(langCounts.entries())
    .map(([language, count]) => ({ language, files: count }))
    .sort((a, b) => b.files - a.files)
    .slice(0, 6);

  return {
    totalProjects: projects.length,
    totalFiles: files.length,
    totalCodingSessions: Math.max(sessionCount, projects.length),
    totalLinesOfCode,
    totalAiInteractions: aiMessages,
    mostUsedLanguages,
    lastActiveAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    accountCreatedAt: accountCreatedAt.toISOString(),
  };
}

export async function loadFullAccountData(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      previousUsername: true,
      name: true,
      passwordHash: true,
      emailVerifiedAt: true,
      role: true,
      passwordUpdatedAt: true,
      deletedAt: true,
      createdAt: true,
      profile: true,
      preferences: true,
      oauthAccounts: {
        select: {
          id: true,
          provider: true,
          email: true,
          displayName: true,
          avatarUrl: true,
          createdAt: true,
        },
      },
      passkeys: {
        select: {
          id: true,
          deviceName: true,
          backedUp: true,
          lastUsedAt: true,
          createdAt: true,
        },
      },
      twoFactor: {
        select: {
          enabled: true,
          emailOtpEnabled: true,
          verifiedAt: true,
        },
      },
      recoveryCodes: {
        where: { usedAt: null },
        select: { id: true },
      },
      subscription: true,
    },
  });

  if (!user || user.deletedAt) return null;

  const stats = await deriveDeveloperStats(user.id, user.createdAt);

  return {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      previousUsername: user.previousUsername,
      name: user.name,
      hasPassword: Boolean(user.passwordHash),
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      role: user.role,
      passwordUpdatedAt: user.passwordUpdatedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    },
    profile: user.profile
      ? {
          ...user.profile,
          languages: parseJsonArray(user.profile.languages),
          frameworks: parseJsonArray(user.profile.frameworks),
          technologies: parseJsonArray(user.profile.technologies),
          skills: parseJsonArray(user.profile.skills),
          createdAt: user.profile.createdAt.toISOString(),
          updatedAt: user.profile.updatedAt.toISOString(),
        }
      : null,
    preferences: user.preferences
      ? {
          ...user.preferences,
          createdAt: user.preferences.createdAt.toISOString(),
          updatedAt: user.preferences.updatedAt.toISOString(),
        }
      : null,
    security: {
      twoFactorEnabled: Boolean(user.twoFactor?.enabled),
      emailOtpEnabled: Boolean(user.twoFactor?.emailOtpEnabled),
      unusedRecoveryCodesCount: user.recoveryCodes.length,
      passkeys: user.passkeys.map((p) => ({
        ...p,
        lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
      connectedAccounts: user.oauthAccounts.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
      availableOAuthProviders: listOAuthProvidersStatus(),
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
    },
    subscription: user.subscription
      ? {
          plan: user.subscription.plan,
          status: user.subscription.status,
          billingInterval: user.subscription.billingInterval,
          currentPeriodEnd:
            user.subscription.currentPeriodEnd?.toISOString() ?? null,
        }
      : {
          plan: "free",
          status: "active",
          billingInterval: "monthly",
          currentPeriodEnd: null,
        },
    stats,
  };
}

export async function loadPublicProfileByUsername(rawUsername: string) {
  const clean = rawUsername.trim().toLowerCase();
  if (!clean) return { status: "not_found" as const };

  const direct = await db.user.findUnique({
    where: { username: clean },
    select: {
      id: true,
      email: true,
      username: true,
      name: true,
      deletedAt: true,
      createdAt: true,
      profile: true,
    },
  });

  if (!direct) {
    const redirected = await db.user.findFirst({
      where: { previousUsername: clean, deletedAt: null },
      select: { username: true },
    });
    if (redirected?.username) {
      return {
        status: "redirect" as const,
        redirectTo: `/profile/${encodeURIComponent(redirected.username)}`,
      };
    }
    return { status: "not_found" as const };
  }

  if (direct.deletedAt) {
    return { status: "not_found" as const };
  }

  const profile = direct.profile;
  if (profile?.visibility === "private") {
    return { status: "private" as const, username: direct.username };
  }

  const stats = await deriveDeveloperStats(direct.id, direct.createdAt);
  const publicProjects =
    profile?.showProjects !== false
      ? await db.project.findMany({
          where: { userId: direct.id },
          orderBy: { updatedAt: "desc" },
          take: 6,
          select: {
            id: true,
            name: true,
            description: true,
            template: true,
            updatedAt: true,
            _count: { select: { files: true } },
          },
        })
      : [];

  return {
    status: "ok" as const,
    profile: {
      username: direct.username,
      displayName: profile?.displayName || direct.name || direct.username,
      fullName: direct.name,
      email: profile?.showEmail ? direct.email : null,
      avatarUrl: profile?.avatarUrl ?? null,
      bio: profile?.bio ?? "",
      location: profile?.location ?? "",
      websiteUrl: profile?.websiteUrl ?? "",
      portfolioUrl: profile?.portfolioUrl ?? "",
      githubUrl: profile?.githubUrl ?? "",
      linkedinUrl: profile?.linkedinUrl ?? "",
      otherSocialUrl: profile?.otherSocialUrl ?? "",
      developerRole: profile?.developerRole ?? "Developer",
      experienceLevel: profile?.experienceLevel ?? "Intermediate",
      languages: parseJsonArray(profile?.languages ?? "[]"),
      frameworks: parseJsonArray(profile?.frameworks ?? "[]"),
      technologies: parseJsonArray(profile?.technologies ?? "[]"),
      skills: parseJsonArray(profile?.skills ?? "[]"),
      favouriteLanguage: profile?.favouriteLanguage ?? "TypeScript",
      preferredEnv: profile?.preferredEnv ?? "Browser WebContainer",
      intro: profile?.intro ?? "",
      visibility: profile?.visibility ?? "public",
      createdAt: direct.createdAt.toISOString(),
      stats: profile?.showActivity !== false ? stats : null,
      projects: publicProjects.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        template: p.template,
        updatedAt: p.updatedAt.toISOString(),
        fileCount: p._count.files,
      })),
    },
  };
}
