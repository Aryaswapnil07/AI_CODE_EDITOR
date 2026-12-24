import React from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  ArrowLeft,
  Calendar,
  Code2,
  FileCode2,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
} from "lucide-react";
import { TemplateLogo } from "@/components/TemplateLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { loadPublicProfileByUsername } from "@/lib/userService";

function safeExternalUrl(url: string): string {
  const t = url.trim();
  if (t.startsWith("https://") || t.startsWith("http://")) return t;
  return "";
}

async function PublicProfileLoader({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  await connection();
  const { username } = await params;
  const result = await loadPublicProfileByUsername(username);

  if (result.status === "not_found") {
    notFound();
  }
  if (result.status === "redirect") {
    redirect(result.redirectTo);
  }

  if (result.status === "private") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 text-center">
        <div className="rounded-xl border border-border bg-card p-8 max-w-md space-y-3">
          <Lock className="mx-auto size-8 text-[var(--accent-orange)]" />
          <h1 className="text-lg font-semibold">@{result.username}</h1>
          <p className="text-xs text-muted-foreground">
            This developer profile is set to private.
          </p>
          <Button render={<Link href="/dashboard" />} variant="outline" size="sm">
            Back to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const p = result.profile;
  const links = [
    { label: "Website", url: safeExternalUrl(p.websiteUrl) },
    { label: "Portfolio", url: safeExternalUrl(p.portfolioUrl) },
    { label: "GitHub", url: safeExternalUrl(p.githubUrl) },
    { label: "LinkedIn", url: safeExternalUrl(p.linkedinUrl) },
    { label: "Social", url: safeExternalUrl(p.otherSocialUrl) },
  ].filter((l) => Boolean(l.url));

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              render={<Link href="/dashboard" />}
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Dashboard
            </Button>
            <div className="flex items-center gap-2">
              <Code2 className="size-4 text-[var(--accent-orange)]" />
              <span className="text-sm font-semibold">@{p.username}</span>
            </div>
          </div>
          <ThemeToggle compact />
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <Card>
          <CardContent className="flex flex-col gap-5 pt-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold">{p.displayName}</h1>
                <Badge variant="outline">@{p.username}</Badge>
                <Badge className="bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
                  {p.developerRole}
                </Badge>
                <Badge variant="secondary">{p.experienceLevel}</Badge>
              </div>
              {p.bio && (
                <p className="max-w-2xl text-sm text-muted-foreground">{p.bio}</p>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
                {p.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" /> {p.location}
                  </span>
                )}
                {p.email && (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="size-3.5" /> {p.email}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3.5" /> Joined{" "}
                  {new Date(p.createdAt).toLocaleDateString()}
                </span>
              </div>
              {links.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {links.map((l) => (
                    <a
                      key={l.label}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs transition-colors hover:border-[var(--accent-orange)]"
                    >
                      <Globe className="size-3" />
                      {l.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {(p.languages.length > 0 ||
          p.frameworks.length > 0 ||
          p.skills.length > 0 ||
          p.intro) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Developer Stack & Bio</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {p.intro && (
                <p className="leading-relaxed text-muted-foreground">{p.intro}</p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {p.languages.map((item) => (
                  <Badge key={`lang-${item}`} variant="outline">
                    {item}
                  </Badge>
                ))}
                {p.frameworks.map((item) => (
                  <Badge key={`fw-${item}`} variant="secondary">
                    {item}
                  </Badge>
                ))}
                {p.skills.map((item) => (
                  <Badge key={`sk-${item}`} variant="outline">
                    {item}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {p.stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardContent className="pt-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <FolderGit2 className="size-3.5 text-[var(--accent-orange)]" />{" "}
                  Projects
                </p>
                <p className="mt-1 text-2xl font-bold">{p.stats.totalProjects}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <FileCode2 className="size-3.5 text-[var(--accent-orange)]" />{" "}
                  Files
                </p>
                <p className="mt-1 text-2xl font-bold">{p.stats.totalFiles}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Code2 className="size-3.5 text-[var(--accent-orange)]" />{" "}
                  Lines of Code
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {p.stats.totalLinesOfCode.toLocaleString()}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <MessageSquare className="size-3.5 text-[var(--accent-orange)]" />{" "}
                  AI Chats
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {p.stats.totalAiInteractions}
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {p.projects.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Workspaces</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {p.projects.map((proj) => (
                <div
                  key={proj.id}
                  className="flex items-center justify-between rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TemplateLogo templateId={proj.template} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{proj.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {proj.fileCount} files · {proj.template}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

export default function PublicProfilePage(props: {
  params: Promise<{ username: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading developer profile...
        </div>
      }
    >
      <PublicProfileLoader params={props.params} />
    </Suspense>
  );
}
