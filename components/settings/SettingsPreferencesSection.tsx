"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Bot,
  Check,
  Download,
  Eye,
  Loader2,
  Save,
  Sliders,
  Trash2,
} from "lucide-react";
import { PasswordInput } from "@/components/auth/PasswordStrengthMeter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/state/SettingsContext";
import { useTheme } from "@/state/ThemeContext";
import type { AccountDashboardData } from "./types";

export function SettingsPreferencesSection({
  section,
  data,
  onRefresh,
}: {
  section: "preferences" | "privacy" | "billing";
  data: AccountDashboardData;
  onRefresh: () => Promise<void>;
}) {
  const router = useRouter();
  const { updateSettings } = useSettings();
  const { setTheme } = useTheme();
  const pr = data.preferences;
  const prof = data.profile;

  // Editor & Workspace & AI & Notifications
  const [editorTheme, setEditorTheme] = useState(pr?.theme ?? "dark");
  const [fontSize, setFontSize] = useState(pr?.fontSize ?? 14);
  const [tabSize, setTabSize] = useState(pr?.tabSize ?? 2);
  const [wordWrap, setWordWrap] = useState(pr?.wordWrap ?? true);
  const [minimap, setMinimap] = useState(pr?.minimap ?? false);
  const [bracketPair, setBracketPair] = useState(pr?.bracketPairColorization ?? true);
  const [autoSave, setAutoSave] = useState(pr?.autoSave ?? true);
  const [formatOnSave, setFormatOnSave] = useState(pr?.formatOnSave ?? false);
  const [intellisense, setIntellisense] = useState(pr?.intellisense ?? true);
  const [defaultLanguage, setDefaultLanguage] = useState(
    pr?.defaultLanguage ?? "typescript"
  );
  const [editorLayout, setEditorLayout] = useState(pr?.editorLayout ?? "standard");

  const [defaultAiProvider, setDefaultAiProvider] = useState<
    "ollama" | "webllm" | "gemini" | "demo"
  >(pr?.defaultAiProvider ?? "ollama");
  const [defaultAiModel, setDefaultAiModel] = useState(
    pr?.defaultAiModel ?? "qwen2.5-coder:3b"
  );
  const [aiEnabled, setAiEnabled] = useState(pr?.aiEnabled ?? true);
  const [codeCompletion, setCodeCompletion] = useState(pr?.codeCompletion ?? true);
  const [contextAware, setContextAware] = useState(pr?.contextAware ?? true);
  const [saveChatHistory, setSaveChatHistory] = useState(pr?.saveChatHistory ?? true);
  const [notifySecurityAlerts, setNotifySecurityAlerts] = useState(
    pr?.notifySecurityAlerts ?? true
  );
  const [notifyLoginAlerts, setNotifyLoginAlerts] = useState(
    pr?.notifyLoginAlerts ?? true
  );

  // Privacy
  const [visibility, setVisibility] = useState<"public" | "private" | "unlisted">(
    prof?.visibility ?? "public"
  );
  const [showEmail, setShowEmail] = useState(prof?.showEmail ?? false);
  const [showActivity, setShowActivity] = useState(prof?.showActivity ?? true);
  const [showProjects, setShowProjects] = useState(prof?.showProjects ?? true);

  // Account deletion
  const [deleteText, setDeleteText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleSavePreferences = async () => {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/users/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: editorTheme,
          fontSize,
          tabSize,
          wordWrap,
          minimap,
          bracketPairColorization: bracketPair,
          autoSave,
          formatOnSave,
          intellisense,
          defaultLanguage,
          editorLayout,
          defaultAiProvider,
          defaultAiModel,
          aiEnabled,
          codeCompletion,
          contextAware,
          saveChatHistory,
          notifySecurityAlerts,
          notifyLoginAlerts,
        }),
      });
      if (!res.ok) throw new Error("Failed to save preferences.");

      updateSettings({
        provider: defaultAiProvider,
        model: defaultAiModel,
        autocompleteEnabled: aiEnabled && codeCompletion,
      });
      if (editorTheme === "light" || editorTheme === "dark") {
        setTheme(editorTheme);
      }

      await onRefresh();
      setMsg("IDE, AI, and notification preferences saved.");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrivacy = async () => {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visibility,
          showEmail,
          showActivity,
          showProjects,
        }),
      });
      if (!res.ok) throw new Error("Failed to save privacy settings.");
      await onRefresh();
      setMsg("Privacy settings updated.");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Privacy save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setErr(null);
    try {
      const res = await fetch("/api/users/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation: deleteText,
          password: deletePassword || undefined,
        }),
      });
      const d = (await res.json()) as { deleted?: boolean; error?: string };
      if (!res.ok || !d.deleted) {
        throw new Error(d.error ?? "Account deletion failed.");
      }
      router.push("/dashboard");
      router.refresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to delete account.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
          <Check className="size-3.5" />
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {err}
        </div>
      )}

      {section === "preferences" && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="size-4 text-[var(--accent-orange)]" />
                Editor & Workspace Preferences
              </CardTitle>
              <CardDescription>
                Persisted to your account across browsers and workspaces.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="pref-theme">Theme</FieldLabel>
                  <select
                    id="pref-theme"
                    value={editorTheme}
                    onChange={(e) =>
                      setEditorTheme(
                        e.target.value as "light" | "dark" | "system" | "high-contrast"
                      )
                    }
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-orange)]"
                  >
                    <option value="dark">Dark (Black / Orange)</option>
                    <option value="light">Light (White / Orange)</option>
                    <option value="system">System</option>
                    <option value="high-contrast">High Contrast</option>
                  </select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="pref-lang">Default Language</FieldLabel>
                  <Input
                    id="pref-lang"
                    value={defaultLanguage}
                    onChange={(e) => setDefaultLanguage(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pref-layout">Editor Layout</FieldLabel>
                  <select
                    id="pref-layout"
                    value={editorLayout}
                    onChange={(e) =>
                      setEditorLayout(
                        e.target.value as "standard" | "zen" | "compact"
                      )
                    }
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-orange)]"
                  >
                    <option value="standard">Standard</option>
                    <option value="zen">Zen Mode</option>
                    <option value="compact">Compact</option>
                  </select>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>Font Size</span>
                    <span className="font-mono">{fontSize}px</span>
                  </div>
                  <Slider
                    value={[fontSize]}
                    min={11}
                    max={22}
                    step={1}
                    onValueChange={(v) =>
                      setFontSize(Array.isArray(v) ? v[0] : v)
                    }
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>Tab Size</span>
                    <span className="font-mono">{tabSize} spaces</span>
                  </div>
                  <Slider
                    value={[tabSize]}
                    min={2}
                    max={8}
                    step={2}
                    onValueChange={(v) => setTabSize(Array.isArray(v) ? v[0] : v)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Word wrap</span>
                  <Switch checked={wordWrap} onCheckedChange={setWordWrap} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Minimap</span>
                  <Switch checked={minimap} onCheckedChange={setMinimap} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Bracket pair colorization</span>
                  <Switch checked={bracketPair} onCheckedChange={setBracketPair} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Auto-save snapshots</span>
                  <Switch checked={autoSave} onCheckedChange={setAutoSave} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Format on save</span>
                  <Switch checked={formatOnSave} onCheckedChange={setFormatOnSave} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>IntelliSense suggestions</span>
                  <Switch checked={intellisense} onCheckedChange={setIntellisense} />
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="size-4 text-[var(--accent-orange)]" />
                AI & Notification Preferences
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Default AI Provider</FieldLabel>
                  <select
                    value={defaultAiProvider}
                    onChange={(e) =>
                      setDefaultAiProvider(
                        e.target.value as "ollama" | "webllm" | "gemini" | "demo"
                      )
                    }
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="ollama">Ollama (Local)</option>
                    <option value="webllm">Browser WebGPU AI</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="demo">Offline Sandbox AI</option>
                  </select>
                </Field>
                <Field>
                  <FieldLabel>Default Model ID</FieldLabel>
                  <Input
                    value={defaultAiModel}
                    onChange={(e) => setDefaultAiModel(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Enable AI Assistant</span>
                  <Switch checked={aiEnabled} onCheckedChange={setAiEnabled} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Inline ghost-text completion</span>
                  <Switch
                    checked={codeCompletion}
                    onCheckedChange={setCodeCompletion}
                  />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Workspace context awareness</span>
                  <Switch checked={contextAware} onCheckedChange={setContextAware} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Persist AI chat history</span>
                  <Switch
                    checked={saveChatHistory}
                    onCheckedChange={setSaveChatHistory}
                  />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span className="flex items-center gap-1.5">
                    <Bell className="size-3.5" /> Security alerts
                  </span>
                  <Switch
                    checked={notifySecurityAlerts}
                    onCheckedChange={setNotifySecurityAlerts}
                  />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>New device login alerts</span>
                  <Switch
                    checked={notifyLoginAlerts}
                    onCheckedChange={setNotifyLoginAlerts}
                  />
                </label>
              </div>

              <Button
                type="button"
                disabled={saving}
                onClick={handleSavePreferences}
                className="bg-[var(--accent-orange)] text-white hover:opacity-90"
              >
                {saving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Save className="mr-2 size-4" />
                )}
                Save Preferences
              </Button>
            </CardContent>
          </Card>
        </>
      )}

      {section === "privacy" && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Eye className="size-4 text-[var(--accent-orange)]" />
                Profile Visibility & Data Controls
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-2">
                {(["public", "unlisted", "private"] as const).map((v) => (
                  <Button
                    key={v}
                    type="button"
                    size="sm"
                    variant={visibility === v ? "default" : "outline"}
                    onClick={() => setVisibility(v)}
                  >
                    {v[0].toUpperCase() + v.slice(1)}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Show email on profile</span>
                  <Switch checked={showEmail} onCheckedChange={setShowEmail} />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Show coding activity</span>
                  <Switch
                    checked={showActivity}
                    onCheckedChange={setShowActivity}
                  />
                </label>
                <label className="flex items-center justify-between rounded border border-border p-2.5">
                  <span>Show workspaces</span>
                  <Switch
                    checked={showProjects}
                    onCheckedChange={setShowProjects}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={handleSavePrivacy}
                  className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                >
                  Save Privacy
                </Button>
                <a
                  href="/api/users/export"
                  download
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary"
                >
                  <Download className="size-3.5" />
                  Export Account Data (JSON)
                </a>
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-destructive">
                <Trash2 className="size-4" />
                Delete Account
              </CardTitle>
              <CardDescription>
                Permanently revokes all sessions, removes linked credentials, and anonymizes your account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDeleteAccount} className="space-y-3 max-w-sm">
                <Field>
                  <FieldLabel>Type DELETE to confirm</FieldLabel>
                  <Input
                    value={deleteText}
                    onChange={(e) => setDeleteText(e.target.value)}
                    placeholder="DELETE"
                    required
                  />
                </Field>
                {data.user.hasPassword && (
                  <Field>
                    <FieldLabel>Current password</FieldLabel>
                    <PasswordInput
                      value={deletePassword}
                      onChange={setDeletePassword}
                      required
                    />
                  </Field>
                )}
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  disabled={deleting || deleteText !== "DELETE"}
                >
                  {deleting && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                  Permanently Delete Account
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      )}

      {section === "billing" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Subscription & Usage</CardTitle>
            <CardDescription>
              Real-time workspace quotas tied to your developer account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div>
                <p className="text-sm font-semibold capitalize">
                  {data.subscription.plan} Plan
                </p>
                <p className="text-muted-foreground">
                  Unlimited cloud workspaces, full Ollama/WebGPU/Gemini support, 2FA, and Passkeys included.
                </p>
              </div>
              <Badge className="bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)] capitalize">
                {data.subscription.status}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Projects</p>
                <p className="mt-1 text-lg font-bold">{data.stats.totalProjects}</p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Files</p>
                <p className="mt-1 text-lg font-bold">{data.stats.totalFiles}</p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Lines of Code</p>
                <p className="mt-1 text-lg font-bold">
                  {data.stats.totalLinesOfCode.toLocaleString()}
                </p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">AI Chats</p>
                <p className="mt-1 text-lg font-bold">
                  {data.stats.totalAiInteractions}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
