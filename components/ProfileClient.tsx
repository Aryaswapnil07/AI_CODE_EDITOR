"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  Cpu,
  FileCode2,
  FolderGit2,
  KeyRound,
  Keyboard,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from "lucide-react";
import { HintTooltip } from "@/components/HintTooltip";
import { TemplateLogo } from "@/components/TemplateLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { ProfileSummaryData } from "@/lib/profileData";
import type { LLMProviderId } from "@/providers/types";
import { SettingsProvider, useSettings } from "@/state/SettingsContext";
import { getClickOrigin, useTheme } from "@/state/ThemeContext";

const PROVIDER_ITEMS: Array<{ label: string; value: LLMProviderId }> = [
  { label: "Ollama (Local)", value: "ollama" },
  { label: "Browser AI (WebGPU Qwen2.5-Coder)", value: "webllm" },
  { label: "Google Gemini (Cloud)", value: "gemini" },
  { label: "Sandbox AI (Offline Demo)", value: "demo" },
];

const SHORTCUTS = [
  { keys: "Ctrl/Cmd + K", action: "AI Inline Diff Edit" },
  { keys: "Alt + \\", action: "Trigger Inline AI Suggest" },
  { keys: "Tab", action: "Accept Ghost Text" },
  { keys: "Ctrl/Cmd + S", action: "Save File Snapshot" },
  { keys: "Ctrl/Cmd + Shift + P", action: "Command Palette" },
  { keys: "Ctrl + C", action: "Stop Terminal Process" },
];

function getInitials(name: string | null | undefined, email?: string): string {
  const source = (name || email || "AC").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function ProfileContent({ initialData }: { initialData: ProfileSummaryData }) {
  const router = useRouter();
  const { settings, updateSettings, resetSettings } = useSettings();
  const { theme, setTheme } = useTheme();

  const [profile, setProfile] = useState(initialData.user);
  const [stats, setStats] = useState(initialData.stats);
  const [recentProjects, setRecentProjects] = useState(
    initialData.recentProjects,
  );

  // Auth state (when signed out as guest)
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Profile update state
  const [displayName, setDisplayName] = useState(initialData.user?.name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);

  const [loggingOut, setLoggingOut] = useState(false);

  const refreshProfileFromServer = async () => {
    try {
      const res = await fetch("/api/profile");
      if (!res.ok) return;
      const data = (await res.json()) as ProfileSummaryData;
      setProfile(data.user);
      setStats(data.stats);
      setRecentProjects(data.recentProjects);
      setDisplayName(data.user?.name ?? "");
    } catch {
      // Ignore refresh error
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
        user?: { id: string; email: string; name: string | null };
        error?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Authentication failed.");
      }
      setAuthPassword("");
      await refreshProfileFromServer();
      router.refresh();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed.",
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingProfile(true);
    setProfileMsg(null);
    setProfileErr(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name: displayName.trim(),
        }),
      });
      const data = (await res.json()) as {
        user?: ProfileSummaryData["user"];
        error?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Could not update profile.");
      }
      setProfile(data.user);
      setDisplayName(data.user.name ?? "");
      setProfileMsg("Display name saved.");
      router.refresh();
    } catch (err) {
      setProfileErr(
        err instanceof Error ? err.message : "Failed to update display name.",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    setPasswordErr(null);

    if (newPassword !== confirmPassword) {
      setPasswordErr("New passwords do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword,
          newPassword,
        }),
      });
      const data = (await res.json()) as { updated?: boolean; error?: string };
      if (!res.ok || !data.updated) {
        throw new Error(data.error ?? "Could not update password.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMsg("Password updated securely.");
    } catch (err) {
      setPasswordErr(
        err instanceof Error ? err.message : "Password update failed.",
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      setProfile(null);
      router.push("/");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const latestProject = recentProjects[0] ?? null;

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-background text-foreground">
      {/* Subtle ambient orange top glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[380px] w-[min(860px,95vw)] -translate-x-1/2 rounded-full opacity-20 blur-[110px]"
        style={{
          background:
            "radial-gradient(circle at 40% 40%, #FF6B00 0%, #EA580C 45%, transparent 80%)",
        }}
      />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <HintTooltip label="Back to Dashboard & Workspaces">
              <Link
                href="/"
                className="group flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 hover:bg-secondary/75 hover:text-foreground"
              >
                <ArrowLeft className="size-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
                <span>Workspaces</span>
              </Link>
            </HintTooltip>
            <div className="hidden items-center gap-2 sm:flex">
              <Code2 className="size-4 text-[var(--accent-orange)]" />
              <span className="text-sm font-semibold tracking-tight">
                Developer Profile
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle showLabel />
            {profile ? (
              <Link
                href="/settings"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-xs font-medium hover:border-[var(--accent-orange)]/70"
              >
                <ShieldCheck className="size-3.5 text-[var(--accent-orange)]" />
                Account Settings
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-xs font-medium hover:border-[var(--accent-orange)]/70"
              >
                <LogIn className="size-3.5 text-[var(--accent-orange)]" />
                Full Auth / 2FA
              </Link>
            )}
            {latestProject && (
              <HintTooltip label={`Open ${latestProject.name} in IDE`}>
                <Button
                  variant="outline"
                  className="h-10 border-border bg-card px-3.5 text-xs hover:border-[var(--accent-orange)]/70"
                  render={<a href={`/ide/${latestProject.id}`} />}
                  nativeButton={false}
                >
                  Open Latest IDE
                </Button>
              </HintTooltip>
            )}
            {profile && (
              <HintTooltip label="End session and return to Dashboard">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={loggingOut}
                  onClick={handleLogout}
                  className="h-10 px-3.5 text-xs font-semibold"
                >
                  {loggingOut ? (
                    <Loader2
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                  ) : (
                    <LogOut data-icon="inline-start" />
                  )}
                  Log out
                </Button>
              </HintTooltip>
            )}
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
        {/* Identity / Session Banner */}
        <Card className="glow-hero-surface border-border bg-card">
          <CardContent className="flex flex-col justify-between gap-6 p-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4 min-w-0">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-[#FF6B00]/50 bg-[#FF6B00] font-mono text-lg font-bold text-[#050505] shadow-[0_0_24px_-6px_rgba(255,107,0,0.65)]">
                {profile ? getInitials(profile.name, profile.email) : "GS"}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-xl font-semibold tracking-tight">
                    {profile
                      ? profile.name || profile.email
                      : "Guest Workspace"}
                  </h1>
                  <Badge
                    variant="outline"
                    className="border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] font-mono text-[10px] text-[var(--accent-orange-ink)]"
                  >
                    {profile ? "Authenticated" : "Guest Mode"}
                  </Badge>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {profile
                    ? `${profile.email} · Joined ${formatDistanceToNow(
                        new Date(profile.createdAt),
                        { addSuffix: true },
                      )}`
                    : "Sign in or create an account to keep private workspaces and personalized security settings."}
                </p>
              </div>
            </div>

            {profile && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-[var(--accent-orange-ink)]" />
                  <span>httpOnly session active</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={loggingOut}
                  onClick={handleLogout}
                  className="h-9 border-destructive/40 bg-destructive/10 px-3.5 text-xs font-medium text-destructive hover:bg-destructive/20"
                >
                  <LogOut data-icon="inline-start" />
                  Sign out
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Guest Sign In / Register Panel when logged out */}
        {!profile && (
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <LogIn className="size-4 text-[var(--accent-orange)]" />
                {authMode === "login"
                  ? "Sign in to your developer profile"
                  : "Create your developer account"}
              </CardTitle>
              <CardDescription>
                Protect your workspaces, chat history, and custom files per
                account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleAuthSubmit}
                className="grid gap-4 sm:grid-cols-2"
              >
                {authMode === "register" && (
                  <Field>
                    <FieldLabel htmlFor="profile-auth-name">
                      Display name
                    </FieldLabel>
                    <Input
                      id="profile-auth-name"
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Alex"
                      className="h-10 bg-background"
                    />
                  </Field>
                )}

                <Field>
                  <FieldLabel htmlFor="profile-auth-email">Email</FieldLabel>
                  <Input
                    id="profile-auth-email"
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="dev@example.com"
                    className="h-10 bg-background"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="profile-auth-password">
                    Password
                  </FieldLabel>
                  <Input
                    id="profile-auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="h-10 bg-background"
                  />
                </Field>

                {authError && (
                  <p className="text-xs text-destructive sm:col-span-2">
                    {authError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <Button
                    type="submit"
                    disabled={authLoading}
                    className="glow-cta h-10 border-0 px-5 text-xs font-semibold text-[#050505]"
                  >
                    {authLoading && (
                      <Loader2
                        className="animate-spin"
                        data-icon="inline-start"
                      />
                    )}
                    {authMode === "login" ? "Sign in" : "Create account"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-10 text-xs"
                    onClick={() => {
                      setAuthError(null);
                      setAuthMode((m) =>
                        m === "login" ? "register" : "login",
                      );
                    }}
                  >
                    {authMode === "login"
                      ? "Need an account? Register"
                      : "Already have an account? Sign in"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Developer Activity Stats */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-border bg-card transition-colors hover:border-[var(--accent-orange)]/45">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">Workspaces</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {stats.projectCount}
                </p>
              </div>
              <FolderGit2 className="size-5 text-[var(--accent-orange-ink)]" />
            </CardContent>
          </Card>

          <Card className="border-border bg-card transition-colors hover:border-[var(--accent-orange)]/45">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">Source Files</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {stats.fileCount}
                </p>
              </div>
              <FileCode2 className="size-5 text-foreground" />
            </CardContent>
          </Card>

          <Card className="border-border bg-card transition-colors hover:border-[var(--accent-orange)]/45">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">AI Messages</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {stats.messageCount}
                </p>
              </div>
              <MessageSquare className="size-5 text-[var(--accent-orange-ink)]" />
            </CardContent>
          </Card>

          <Card className="border-border bg-card transition-colors hover:border-[var(--accent-orange)]/45">
            <CardContent className="flex items-center justify-between p-4">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Active AI</p>
                <p className="mt-1 truncate font-mono text-sm font-semibold">
                  {settings.provider} · {settings.model}
                </p>
              </div>
              <Cpu className="size-5 shrink-0 text-[var(--accent-orange)]" />
            </CardContent>
          </Card>
        </section>

        {/* Account Details & Password (Authenticated users) */}
        {profile && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <User className="size-4 text-[var(--accent-orange-ink)]" />
                  Account Identity
                </CardTitle>
                <CardDescription>
                  Update how your name appears in the dashboard and signed
                  session.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleUpdateName} className="space-y-4">
                  <Field>
                    <FieldLabel htmlFor="profile-display-name">
                      Display name
                    </FieldLabel>
                    <Input
                      id="profile-display-name"
                      required
                      maxLength={64}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="h-10 bg-background"
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="profile-email-readonly">
                      Account email
                    </FieldLabel>
                    <Input
                      id="profile-email-readonly"
                      disabled
                      value={profile.email}
                      className="h-10 bg-background font-mono text-xs opacity-80"
                    />
                  </Field>

                  {profileErr && (
                    <p className="text-xs text-destructive">{profileErr}</p>
                  )}
                  {profileMsg && (
                    <p className="flex items-center gap-1.5 text-xs text-[var(--accent-orange-ink)]">
                      <Check className="size-3.5" />
                      {profileMsg}
                    </p>
                  )}

                  <Button
                    type="submit"
                    disabled={savingProfile || !displayName.trim()}
                    className="glow-cta h-9 border-0 px-4 text-xs font-semibold text-[#050505]"
                  >
                    {savingProfile && (
                      <Loader2
                        className="animate-spin"
                        data-icon="inline-start"
                      />
                    )}
                    Save profile
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4 text-[var(--accent-orange-ink)]" />
                  Password &amp; Security
                </CardTitle>
                <CardDescription>
                  Passwords are hashed with per-user salted scrypt before
                  storage.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleChangePassword} className="space-y-3">
                  <Field>
                    <FieldLabel htmlFor="current-password">
                      Current password
                    </FieldLabel>
                    <Input
                      id="current-password"
                      type="password"
                      required
                      minLength={6}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="h-9 bg-background"
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="new-password">
                        New password
                      </FieldLabel>
                      <Input
                        id="new-password"
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="h-9 bg-background"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="confirm-password">
                        Confirm password
                      </FieldLabel>
                      <Input
                        id="confirm-password"
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="h-9 bg-background"
                      />
                    </Field>
                  </div>

                  {passwordErr && (
                    <p className="text-xs text-destructive">{passwordErr}</p>
                  )}
                  {passwordMsg && (
                    <p className="flex items-center gap-1.5 text-xs text-[var(--accent-orange-ink)]">
                      <Check className="size-3.5" />
                      {passwordMsg}
                    </p>
                  )}

                  <Button
                    type="submit"
                    variant="outline"
                    disabled={savingPassword}
                    className="h-9 border-border px-4 text-xs hover:border-[var(--accent-orange)]/70"
                  >
                    {savingPassword && (
                      <Loader2
                        className="animate-spin"
                        data-icon="inline-start"
                      />
                    )}
                    Update password
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Code Editor Preferences & AI Defaults */}
        <Card className="border-border bg-card">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="size-4 text-[var(--accent-orange-ink)]" />
                Code Editor &amp; AI Defaults
              </CardTitle>
              <CardDescription>
                Synced automatically with Monaco Editor, inline autocomplete,
                and the AI Agent loop.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetSettings}
              className="h-8 text-xs hover:border-[var(--accent-orange)]/70"
            >
              <RotateCcw data-icon="inline-start" />
              Reset Defaults
            </Button>
          </CardHeader>

          <CardContent className="space-y-6">
            <FieldGroup className="gap-5">
              <Field>
                <FieldLabel>Editor Theme Palette</FieldLabel>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={(e) => setTheme("dark", getClickOrigin(e))}
                    className={`flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      theme === "dark"
                        ? "border-[#FF6B00] bg-[#0A0A0A] text-white shadow-[0_0_0_1px_#FF6B00]"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Moon className="size-3.5 text-[#FF8A3D]" />
                    <span>Dark (Black · White · Orange)</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => setTheme("light", getClickOrigin(e))}
                    className={`flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      theme === "light"
                        ? "border-[#FF6B00] bg-white text-[#0A0A0A] shadow-[0_0_0_1px_#FF6B00]"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Sun className="size-3.5 text-[#D94E00]" />
                    <span>Light (White · Orange · Black)</span>
                  </button>
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel>Default Provider</FieldLabel>
                  <Select
                    items={PROVIDER_ITEMS}
                    value={settings.provider}
                    onValueChange={(val) => {
                      if (val) {
                        updateSettings({ provider: val as LLMProviderId });
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 w-full bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {PROVIDER_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="profile-model-id">Model ID</FieldLabel>
                  <Input
                    id="profile-model-id"
                    value={settings.model}
                    onChange={(e) => updateSettings({ model: e.target.value })}
                    className="h-9 bg-background font-mono text-xs"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="profile-ollama-url">
                    Local Ollama URL
                  </FieldLabel>
                  <Input
                    id="profile-ollama-url"
                    value={settings.ollamaUrl}
                    onChange={(e) =>
                      updateSettings({ ollamaUrl: e.target.value })
                    }
                    className="h-9 bg-background font-mono text-xs"
                  />
                </Field>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <div className="flex items-center justify-between">
                    <FieldLabel>Temperature</FieldLabel>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {settings.temperature.toFixed(1)}
                    </span>
                  </div>
                  <Slider
                    value={settings.temperature}
                    min={0}
                    max={1}
                    step={0.1}
                    onValueChange={(val) =>
                      updateSettings({
                        temperature: Number(Array.isArray(val) ? val[0] : val),
                      })
                    }
                  />
                </Field>

                <Field>
                  <div className="flex items-center justify-between">
                    <FieldLabel>Agent Max Steps</FieldLabel>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {settings.agentMaxIterations}
                    </span>
                  </div>
                  <Slider
                    value={settings.agentMaxIterations}
                    min={2}
                    max={12}
                    step={1}
                    onValueChange={(val) =>
                      updateSettings({
                        agentMaxIterations: Number(
                          Array.isArray(val) ? val[0] : val,
                        ),
                      })
                    }
                  />
                </Field>
              </div>

              <div className="grid gap-3 rounded-xl border border-border bg-background/70 p-4 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <FieldLabel htmlFor="profile-switch-autocomplete">
                      Inline AI Ghost Text
                    </FieldLabel>
                    <FieldDescription className="text-xs">
                      Live FIM suggestions across all languages while typing
                    </FieldDescription>
                  </div>
                  <Switch
                    id="profile-switch-autocomplete"
                    checked={settings.autocompleteEnabled}
                    onCheckedChange={(checked) =>
                      updateSettings({ autocompleteEnabled: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <FieldLabel htmlFor="profile-switch-approval">
                      Agent Approval Guardrail
                    </FieldLabel>
                    <FieldDescription className="text-xs">
                      Require diff &amp; npm command confirmation before writes
                    </FieldDescription>
                  </div>
                  <Switch
                    id="profile-switch-approval"
                    checked={settings.agentApprovalMode}
                    onCheckedChange={(checked) =>
                      updateSettings({ agentApprovalMode: checked })
                    }
                  />
                </div>
              </div>
            </FieldGroup>
          </CardContent>
        </Card>

        {/* Recent Workspaces + Keyboard Shortcuts */}
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-[var(--accent-orange-ink)]" />
                Recent Workspaces
              </CardTitle>
              <CardDescription>
                {stats.templates.length > 0
                  ? stats.templates
                      .map((t) => `${t.template} (${t.count})`)
                      .join(" · ")
                  : "Jump straight back into any saved workspace."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recentProjects.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No workspaces saved yet. Create one from the Dashboard.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-background/70">
                  {recentProjects.map((proj) => (
                    <div
                      key={proj.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-secondary/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <TemplateLogo templateId={proj.template} size="sm" />
                          <a
                            href={`/ide/${proj.id}`}
                            className="truncate text-xs font-medium text-foreground hover:text-[var(--accent-orange-ink)]"
                          >
                            {proj.name}
                          </a>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            {proj.template}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {proj.fileCount} files · Edited{" "}
                          {formatDistanceToNow(new Date(proj.updatedAt), {
                            addSuffix: true,
                          })}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs hover:border-[var(--accent-orange)]/70"
                        render={<a href={`/ide/${proj.id}`} />}
                        nativeButton={false}
                      >
                        Open IDE
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Keyboard className="size-4 text-[var(--accent-orange-ink)]" />
                IDE Keyboard Shortcuts
              </CardTitle>
              <CardDescription>
                Essential shortcuts active inside Monaco and the WebContainer
                terminal.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {SHORTCUTS.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between rounded-lg border border-border bg-background/70 px-3 py-2 text-xs"
                >
                  <span className="text-muted-foreground">{item.action}</span>
                  <kbd className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-[var(--accent-orange-ink)]">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Dedicated Session / Logout Card */}
        {profile && (
          <>
            <Separator />
            <Card className="border-destructive/35 bg-card">
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    Session Management
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Log out clears your signed httpOnly cookie on this browser
                    and returns to the public dashboard.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={loggingOut}
                  onClick={handleLogout}
                  className="h-10 px-5 text-xs font-semibold"
                >
                  {loggingOut ? (
                    <Loader2
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                  ) : (
                    <LogOut data-icon="inline-start" />
                  )}
                  Log out of account
                </Button>
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}

export function ProfileClient({
  initialData,
}: {
  initialData: ProfileSummaryData;
}) {
  return (
    <SettingsProvider>
      <ProfileContent initialData={initialData} />
    </SettingsProvider>
  );
}
