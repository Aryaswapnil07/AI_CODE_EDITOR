"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import {
  Bot,
  Code2,
  Cpu,
  Database,
  FileDiff,
  Globe,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  User,
  Wand2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HintTooltip } from "@/components/HintTooltip";
import { TemplateLogo } from "@/components/TemplateLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import type { SessionUser } from "@/lib/auth";
import { probeBrowserOllama } from "@/lib/clientOllama";
import { PROJECT_TEMPLATES } from "@/lib/templates";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const MAX_GUEST_PROJECTS = 2;

export interface DashboardProjectItem {
  id: string;
  name: string;
  description: string;
  template: string;
  userId: string | null;
  createdAt: string;
  updatedAt: string;
  _count: {
    files: number;
    chats: number;
  };
}

interface DashboardClientProps {
  initialProjects: DashboardProjectItem[];
  initialUser: SessionUser | null;
  initialNextCursor?: string | null;
}

const CAPABILITIES = [
  {
    icon: Globe,
    title: "In-browser WebContainer runtime",
    description:
      "Mount multi-file React, TypeScript, and Node projects directly inside browser memory with npm install, Vite HMR, and a sandboxed live preview.",
    accent: "text-[var(--accent-orange-ink)]",
  },
  {
    icon: Bot,
    title: "Local Ollama & Gemini streaming",
    description:
      "Stream token-by-token responses from local Ollama coding models or Gemini cloud fallback through a unified, SSRF-hardened Next.js proxy.",
    accent: "text-foreground",
  },
  {
    icon: FileDiff,
    title: "Diff-first autonomous agent",
    description:
      "Every AI edit, Ctrl/Cmd+K inline rewrite, and multi-step agent write_file or npm command is staged for side-by-side review before touching disk.",
    accent: "text-[var(--accent-orange)]",
  },
  {
    icon: ShieldCheck,
    title: "Ghost-text inline autocomplete",
    description:
      "Subword-smart Fill-in-the-Middle completions from your local Ollama model while you write code, complete with prefix caching and Tab-to-accept.",
    accent: "text-foreground",
  },
];

export function DashboardClient({
  initialProjects,
  initialUser,
  initialNextCursor = null,
}: DashboardClientProps) {
  const router = useRouter();
  const pageRef = useRef<HTMLDivElement | null>(null);

  const [projects, setProjects] =
    useState<DashboardProjectItem[]>(initialProjects);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(initialUser);

  const [createOpen, setCreateOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState(
    PROJECT_TEMPLATES[0].id
  );
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authName, setAuthName] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [envStatus, setEnvStatus] = useState<{
    ollamaConnected: boolean | null;
    ollamaModels: string[];
    geminiConfigured: boolean;
  }>({
    ollamaConnected: null,
    ollamaModels: [],
    geminiConfigured: false,
  });

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".hero-reveal", {
          y: 22,
          opacity: 0,
          duration: 0.6,
          stagger: 0.08,
          ease: "power3.out",
          clearProps: "transform",
        });

        gsap.to(".hero-parallax", {
          yPercent: -5,
          ease: "none",
          scrollTrigger: {
            trigger: ".hero-section",
            start: "top top",
            end: "bottom top",
            scrub: 0.5,
          },
        });

        gsap.from(".capability-card", {
          y: 24,
          opacity: 0,
          duration: 0.55,
          stagger: 0.09,
          ease: "power2.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: ".capabilities-grid",
            start: "top 85%",
            once: true,
          },
        });

        gsap.from(".scroll-section", {
          y: 20,
          opacity: 0,
          duration: 0.5,
          stagger: 0.1,
          ease: "power2.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: ".scroll-section",
            start: "top 88%",
            once: true,
          },
        });
      });

      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.from(".hero-reveal, .capability-card, .scroll-section", {
          opacity: 0,
          duration: 0.2,
          stagger: 0.04,
        });
      });
    },
    { scope: pageRef }
  );

  useEffect(() => {
    let active = true;
    fetch("/api/models")
      .then((r) => (r.ok ? r.json() : null))
      .then(async (data) => {
        if (!active || !data) return;
        let ollamaConnected = Boolean(data.ollamaConnected);
        let ollamaModels = Array.isArray(data.models)
          ? data.models
              .filter((m: { provider: string }) => m.provider === "ollama")
              .map((m: { id: string }) => m.id)
          : [];
        if (!ollamaConnected) {
          const browserProbe = await probeBrowserOllama("http://localhost:11434");
          if (!active) return;
          if (browserProbe.connected) {
            ollamaConnected = true;
            ollamaModels = browserProbe.models.map((m) => m.id);
          }
        }
        setEnvStatus({
          ollamaConnected,
          ollamaModels,
          geminiConfigured: Boolean(data.geminiConfigured),
        });
      })
      .catch(() => {
        if (active) {
          setEnvStatus((s) => ({ ...s, ollamaConnected: false }));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshProjects = async () => {
    const res = await fetch("/api/projects?limit=24");
    if (res.ok) {
      const data = (await res.json()) as {
        projects: DashboardProjectItem[];
        nextCursor?: string | null;
      };
      setProjects(data.projects ?? []);
      setNextCursor(data.nextCursor ?? null);
    }
  };

  const handleLoadMoreProjects = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/projects?limit=24&cursor=${encodeURIComponent(nextCursor)}`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          projects: DashboardProjectItem[];
          nextCursor?: string | null;
        };
        setProjects((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...(data.projects ?? []).filter((p) => !seen.has(p.id))];
        });
        setNextCursor(data.nextCursor ?? null);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = projectName.trim();
    if (!trimmed) return;
    setCreating(true);
    setCreateError(null);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          template: selectedTemplate,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
        };
        if (err.code === "GUEST_LIMIT_REACHED") {
          setCreateOpen(false);
          setAuthMode("register");
          setAuthError(
            err.error ||
              "Guest limit reached (2 IDEs). Sign in or create an account for more IDEs."
          );
          setAuthOpen(true);
          setCreating(false);
          return;
        }
        throw new Error(err.error || "Failed to create project");
      }
      const data = (await res.json()) as { project: DashboardProjectItem };
      // Full document navigation ensures /ide/:path* COOP/COEP headers apply on arrival
      window.location.href = `/ide/${data.project.id}`;
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create project"
      );
      setCreating(false);
    }
  };

  const handleDeleteProject = async (id: string, name: string) => {
    if (!window.confirm(`Delete workspace "${name}" and all its files?`)) return;
    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (res.ok) {
      setProjects((prev) => prev.filter((p) => p.id !== id));
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: authMode,
          email: authEmail,
          name: authMode === "register" ? authName : undefined,
          password: authPassword,
        }),
      });
      const data = (await res.json()) as {
        user?: SessionUser;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Authentication failed");
      }
      setUser(data.user ?? null);
      setAuthOpen(false);
      await refreshProjects();
      router.refresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const guestLimitReached = !user && projects.length >= MAX_GUEST_PROJECTS;

  const openCreateOrPromptLogin = (templateId?: string, defaultName?: string) => {
    if (guestLimitReached) {
      setAuthMode("register");
      setAuthError(
        `Guest limit reached (${MAX_GUEST_PROJECTS}/${MAX_GUEST_PROJECTS} IDEs). Login or create an account to launch more IDEs.`
      );
      setAuthOpen(true);
      return;
    }
    if (templateId) setSelectedTemplate(templateId);
    if (defaultName) setProjectName(defaultName);
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleLogout = async () => {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setUser(null);
    await refreshProjects();
    router.refresh();
  };

  return (
    <div ref={pageRef} className="relative min-h-dvh overflow-x-clip bg-background text-foreground">
      {/* Subtle ambient orange-to-white top glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[min(920px,95vw)] -translate-x-1/2 rounded-full opacity-25 blur-[110px]"
        style={{
          background:
            "radial-gradient(circle at 35% 40%, #FF6B00 0%, #EA580C 45%, rgba(255,255,255,0.12) 70%, transparent 85%)",
        }}
      />

      {/* Sticky Navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/50 bg-card text-primary shadow-[0_0_16px_-4px_rgba(255,107,0,0.5)]">
              <Code2 className="size-4" />
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                AetherCode
              </span>
              <Badge variant="outline" className="hidden font-mono text-[10px] sm:inline-flex">
                Browser IDE
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle showLabel />
            {user ? (
              <div className="flex h-10 items-center gap-1 rounded-lg border border-border bg-card px-2 text-xs">
                <HintTooltip label="Open Developer Profile & Preferences">
                  <Link
                    href="/profile"
                    className="flex h-8 items-center gap-2 rounded-md px-1.5 transition-colors hover:bg-secondary hover:text-[var(--accent-orange-ink)]"
                  >
                    <User className="size-3.5 text-[var(--accent-orange-ink)]" />
                    <span className="max-w-28 truncate sm:max-w-none">
                      {user.name || user.email}
                    </span>
                  </Link>
                </HintTooltip>
                <HintTooltip label="Account & Security Settings">
                  <Button
                    variant="outline"
                    size="xs"
                    className="hidden sm:inline-flex hover:border-[var(--accent-orange)]/70"
                    render={<Link href="/settings" />}
                    nativeButton={false}
                  >
                    Settings
                  </Button>
                </HintTooltip>
                <HintTooltip label="Sign out">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={handleLogout}
                    aria-label="Sign out"
                    className="hover:bg-destructive/15 hover:text-destructive"
                  >
                    <LogOut />
                  </Button>
                </HintTooltip>
              </div>
            ) : (
              <>
                <HintTooltip label="Open Developer Profile & Preferences">
                  <Button
                    variant="outline"
                    className="h-10 px-3 text-xs hover:border-[var(--accent-orange)]/70"
                    render={<Link href="/profile" />}
                    nativeButton={false}
                  >
                    <User data-icon="inline-start" />
                    Profile
                  </Button>
                </HintTooltip>
                <Button
                  variant="outline"
                  className="h-10 px-3.5 text-xs hover:border-[var(--accent-orange)]/70"
                  render={<Link href="/login" />}
                  nativeButton={false}
                >
                  <LogIn data-icon="inline-start" />
                  Sign in
                </Button>
                <Button
                  variant="outline"
                  className="hidden h-10 px-3 text-xs sm:inline-flex hover:border-[var(--accent-orange)]/70"
                  render={<Link href="/register" />}
                  nativeButton={false}
                >
                  Register
                </Button>
              </>
            )}

            <Button
              type="button"
              className="glow-cta h-10 border-0 px-4 text-xs font-semibold text-[#050505]"
              onClick={() => openCreateOrPromptLogin()}
            >
              <Plus data-icon="inline-start" />
              {guestLimitReached ? "Login for more IDE" : "New Project"}
            </Button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-6xl space-y-20 px-4 py-12 sm:px-6 lg:py-16">
        {/* Hero Section */}
        <section className="hero-section grid gap-10 lg:grid-cols-[1.15fr_1fr] lg:items-center">
          <div className="space-y-6">
            <div className="hero-reveal inline-flex items-center gap-2 rounded-full border border-border bg-card/90 px-3 py-1.5 text-xs text-muted-foreground">
              <span className="size-2 rounded-full bg-[#FF6B00] shadow-[0_0_8px_#FF6B00]" />
              <span>Monaco · WebContainer · Local Ollama · Prisma</span>
            </div>

            <h1 className="hero-reveal text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-5xl sm:leading-[1.08]">
              Code, run, and ship inside your browser with{" "}
              <span className="text-[var(--accent-orange-ink)]">local AI</span>.
            </h1>

            <p className="hero-reveal max-w-[54ch] text-base leading-relaxed text-muted-foreground">
              Edit multi-file TypeScript and React workspaces in Monaco, boot
              Node and Vite inside an isolated WebContainer with live HMR, and
              inspect every AI or agent edit through side-by-side diffs before it
              writes to disk.
            </p>

            <div className="hero-reveal flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                size="lg"
                className="glow-cta h-11 border-0 px-5 text-sm font-semibold text-[#050505]"
                onClick={() => openCreateOrPromptLogin()}
              >
                <Plus data-icon="inline-start" />
                {guestLimitReached ? "Login for more IDE" : "Launch new workspace"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 px-4 text-sm"
                onClick={() => {
                  document
                    .getElementById("workspaces-section")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Browse workspaces ({projects.length})
              </Button>
            </div>
          </div>

          {/* Interactive Workbench Preview / Runtime Diagnostics Frame */}
          <div className="hero-reveal hero-parallax studio-drafting-grid glow-hero-surface relative overflow-hidden rounded-2xl border border-border bg-[var(--surface-void)] p-5">
            <div className="mb-4 flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-[#FF6B00]" />
                <span className="size-2.5 rounded-full bg-[#FF8A3D]/70" />
                <span className="size-2.5 rounded-full bg-foreground/75" />
                <span className="ml-2 font-mono text-xs text-muted-foreground">
                  workbench.status
                </span>
              </div>
              <Badge variant="secondary" className="font-mono text-[10px]">
                COOP/COEP ready
              </Badge>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-border bg-card/95 px-3.5 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
                    <Cpu className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">Local Ollama</p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {envStatus.ollamaModels.length > 0
                        ? envStatus.ollamaModels.join(", ")
                        : "127.0.0.1:11434"}
                    </p>
                  </div>
                </div>
                {envStatus.ollamaConnected === null ? (
                  <Badge variant="outline" className="font-mono text-[11px]">
                    Probing
                  </Badge>
                ) : envStatus.ollamaConnected ? (
                  <Badge className="border border-border bg-secondary font-mono text-[11px] text-foreground">
                    Online ({envStatus.ollamaModels.length})
                  </Badge>
                ) : (
                  <Badge className="border border-[#FF6B00]/45 bg-[var(--accent-orange-soft)] font-mono text-[11px] text-[var(--accent-orange-ink)]">
                    Offline
                  </Badge>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border bg-card/95 px-3.5 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                    <Wand2 className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Inline Suggest & Agent
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      Alt+\ ghost text · Ctrl/Cmd+K diff
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {envStatus.geminiConfigured ? "Gemini + Demo" : "Active"}
                </Badge>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border bg-card/95 px-3.5 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
                    <Database className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Prisma Workspace DB
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      Debounced snapshots + chat history
                    </p>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                  {projects.length} saved
                </Badge>
              </div>
            </div>
          </div>
        </section>

        {/* Scroll-Revealed Architecture & Capabilities */}
        <section className="space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Engineered for fast coding and safe execution
            </h2>
            <p className="max-w-[60ch] text-sm text-muted-foreground">
              Every pane stays responsive while typing or streaming, and every
              agent action stays bounded inside the browser sandbox.
            </p>
          </div>

          <div className="capabilities-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <Card
                  key={cap.title}
                  className="capability-card border-border bg-card/90 transition-colors hover:border-primary/45"
                >
                  <CardHeader className="pb-2">
                    <div className="mb-2 flex size-9 items-center justify-center rounded-lg border border-border bg-background">
                      <Icon className={`size-4 ${cap.accent}`} />
                    </div>
                    <CardTitle className="text-sm font-semibold">
                      {cap.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="text-xs leading-relaxed">
                      {cap.description}
                    </CardDescription>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        <Separator />

        {/* Starter Templates */}
        <section className="scroll-section space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              Starter templates
            </h2>
            <span className="text-xs text-muted-foreground">
              Boots inside WebContainer in one click
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PROJECT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  openCreateOrPromptLogin(tpl.id, `my-${tpl.id}`)
                }
                className="group relative flex min-h-36 flex-col justify-between rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary/60 hover:bg-secondary/60"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background transition-colors group-hover:border-[var(--accent-orange)]/60">
                        <TemplateLogo templateId={tpl.id} size="md" />
                      </div>
                      <span className="truncate text-sm font-semibold text-foreground">
                        {tpl.name}
                      </span>
                    </div>
                    <Badge variant="outline" className="shrink-0 font-mono text-[10px] text-[var(--accent-orange-ink)]">
                      {tpl.badge}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {tpl.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-[var(--accent-orange-ink)]">
                  <Sparkles className="size-3.5" />
                  <span>Create {tpl.name} workspace</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Saved Workspaces */}
        <section id="workspaces-section" className="scroll-section space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              Saved workspaces
            </h2>
            <div className="flex items-center gap-2">
              {!user && (
                <Badge
                  variant="outline"
                  className={`font-mono text-[11px] ${
                    guestLimitReached
                      ? "border-[var(--accent-orange)]/60 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                      : "text-muted-foreground"
                  }`}
                >
                  Guest limit: {Math.min(projects.length, MAX_GUEST_PROJECTS)}/{MAX_GUEST_PROJECTS} IDEs
                </Badge>
              )}
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {projects.length} total
              </span>
            </div>
          </div>

          {guestLimitReached && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] px-4 py-3 text-xs">
              <span className="text-foreground">
                Guest workspaces are limited to <strong>{MAX_GUEST_PROJECTS} IDEs</strong> without login. Sign in or create a free account to unlock unlimited IDEs.
              </span>
              <Button
                type="button"
                size="sm"
                className="glow-cta h-8 border-0 px-3 text-xs font-semibold text-[#050505]"
                onClick={() => {
                  setAuthMode("register");
                  setAuthError(null);
                  setAuthOpen(true);
                }}
              >
                <LogIn data-icon="inline-start" />
                Login for more IDEs
              </Button>
            </div>
          )}

          {projects.length === 0 ? (
            <Empty className="border border-border bg-card/40 py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Terminal />
                </EmptyMedia>
                <EmptyTitle>No workspaces created yet</EmptyTitle>
                <EmptyDescription>
                  Pick a starter template above or launch a new workspace to
                  open Monaco and WebContainer.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  type="button"
                  className="glow-cta h-10 border-0 px-4 text-xs font-semibold text-[#050505]"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus data-icon="inline-start" />
                  Create workspace
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="divide-y divide-border">
                {projects.map((proj) => (
                  <div
                    key={proj.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 transition-colors hover:bg-secondary/45"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <TemplateLogo templateId={proj.template} size="sm" />
                        <a
                          href={`/ide/${proj.id}`}
                          className="truncate text-sm font-medium text-foreground transition-colors hover:text-[var(--accent-orange-ink)]"
                        >
                          {proj.name}
                        </a>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {proj.template}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 pl-6 text-xs text-muted-foreground tabular-nums">
                        <span>{proj._count.files} files</span>
                        <span>
                          Edited{" "}
                          {formatDistanceToNow(new Date(proj.updatedAt), {
                            addSuffix: true,
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        className="h-10 px-3.5 text-xs"
                        render={<a href={`/ide/${proj.id}`} />}
                        nativeButton={false}
                      >
                        Open IDE
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-10 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        aria-label={`Delete ${proj.name}`}
                        onClick={() => handleDeleteProject(proj.id, proj.name)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              {nextCursor && (
                <div className="border-t border-border p-3 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingMore}
                    onClick={handleLoadMoreProjects}
                  >
                    {loadingMore && (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    )}
                    Load more workspaces
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        <footer className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row">
          <p className="font-mono">
            AetherCode Browser IDE · Local &amp; Cloud Developer Platform
          </p>
          <nav
            aria-label="Legal and support"
            className="flex flex-wrap items-center gap-4"
          >
            <Link href="/privacy" className="hover:text-foreground hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-foreground hover:underline">
              Terms of Service
            </Link>
            <Link href="/support" className="hover:text-foreground hover:underline">
              Support
            </Link>
            <Link href="/settings" className="hover:text-foreground hover:underline">
              Account &amp; Deletion
            </Link>
          </nav>
        </footer>
      </main>

      {/* Accessible shadcn/ui Create Workspace Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create workspace</DialogTitle>
            <DialogDescription>
              Seed a new multi-file project into SQLite and open the browser
              IDE.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProject} className="flex flex-col gap-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="project-name-input">
                  Workspace name
                </FieldLabel>
                <Input
                  id="project-name-input"
                  autoFocus
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. habit-tracker-app"
                  className="h-10 bg-background"
                />
              </Field>

              <Field>
                <FieldLabel>Starter template</FieldLabel>
                <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {PROJECT_TEMPLATES.map((tpl) => (
                    <label
                      key={tpl.id}
                      className={`flex min-h-10 cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                        selectedTemplate === tpl.id
                          ? "border-primary bg-primary/10"
                          : "border-border bg-background hover:border-primary/40"
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <input
                          type="radio"
                          name="template"
                          checked={selectedTemplate === tpl.id}
                          onChange={() => setSelectedTemplate(tpl.id)}
                          className="accent-[#FF6B00]"
                        />
                        <TemplateLogo templateId={tpl.id} size="sm" />
                        <span>{tpl.name}</span>
                      </span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {tpl.badge}
                      </Badge>
                    </label>
                  ))}
                </div>
              </Field>
            </FieldGroup>

            {createError && (
              <p className="text-xs text-destructive">{createError}</p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creating || !projectName.trim()}
                className="glow-cta h-10 border-0 font-semibold text-[#050505]"
              >
                {creating && <Loader2 className="animate-spin" data-icon="inline-start" />}
                Create & Open IDE
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Accessible shadcn/ui Auth Dialog */}
      <Dialog open={authOpen} onOpenChange={setAuthOpen}>
        <DialogContent className="border-border bg-card sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {authMode === "login"
                ? "Sign in to private workspaces"
                : "Create an account"}
            </DialogTitle>
            <DialogDescription>
              Keep projects private to your account with httpOnly signed
              sessions.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAuthSubmit} className="flex flex-col gap-4">
            <FieldGroup>
              {authMode === "register" && (
                <Field>
                  <FieldLabel htmlFor="auth-name">Name</FieldLabel>
                  <Input
                    id="auth-name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Alex"
                    className="h-10 bg-background"
                  />
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="auth-email">Email</FieldLabel>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="dev@example.com"
                  className="h-10 bg-background"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="auth-password">Password</FieldLabel>
                <Input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="h-10 bg-background"
                />
              </Field>
            </FieldGroup>

            {authError && (
              <p className="text-xs text-destructive">{authError}</p>
            )}

            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                type="submit"
                disabled={authLoading}
                className="glow-cta h-10 w-full border-0 font-semibold text-[#050505]"
              >
                {authLoading && <Loader2 className="animate-spin" data-icon="inline-start" />}
                {authMode === "login" ? "Sign in" : "Create account"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-9 w-full text-xs"
                onClick={() =>
                  setAuthMode((m) => (m === "login" ? "register" : "login"))
                }
              >
                {authMode === "login"
                  ? "Need an account? Register"
                  : "Already have an account? Sign in"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
