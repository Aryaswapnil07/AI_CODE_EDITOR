"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
  SkipForward,
} from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { useTheme } from "@/state/ThemeContext";

const LANGUAGE_CHOICES = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "C",
  "React",
  "Next.js",
  "Node.js",
];

const EXPERIENCE_LEVELS = [
  "Beginner",
  "Intermediate",
  "Advanced",
  "Senior / Staff",
];

const DEVELOPER_ROLES = [
  "Student",
  "Beginner developer",
  "Frontend developer",
  "Backend developer",
  "Full-stack developer",
  "AI/ML developer",
  "DevOps engineer",
  "Professional software engineer",
  "Other",
];

export function OnboardingWizard({
  initialEmail,
  initialUsername,
  initialDisplayName,
  emailVerified,
  emailDeliveryConfigured,
}: {
  initialEmail: string;
  initialUsername: string;
  initialDisplayName: string;
  emailVerified: boolean;
  emailDeliveryConfigured: boolean;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [step, setStep] = useState(2); // Step 1 already completed during registration

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [username, setUsername] = useState(initialUsername);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bio, setBio] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("Intermediate");

  const [selectedLangs, setSelectedLangs] = useState<string[]>([
    "TypeScript",
    "Python",
  ]);
  const [editorTheme, setEditorTheme] = useState<"dark" | "light" | "system">(
    "dark"
  );
  const [fontSize, setFontSize] = useState(14);
  const [editorLayout, setEditorLayout] = useState<
    "standard" | "zen" | "compact"
  >("standard");

  const [developerRole, setDeveloperRole] = useState("Full-stack developer");
  const [resendState, setResendState] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleLanguage = (lang: string) => {
    setSelectedLangs((prev) =>
      prev.includes(lang) ? prev.filter((x) => x !== lang) : [...prev, lang]
    );
  };

  const handleResendVerification = async () => {
    setResendState(null);
    const res = await fetch("/api/auth/resend-verification", { method: "POST" });
    const data = (await res.json()) as {
      sent?: boolean;
      alreadyVerified?: boolean;
      error?: string;
    };
    if (data.alreadyVerified) {
      setResendState("Your email is already verified.");
    } else if (data.sent) {
      setResendState("Verification link sent to your inbox.");
    } else {
      setResendState(data.error ?? "Email delivery unavailable.");
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    setError(null);
    try {
      const profileRes = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName || undefined,
          username: username || undefined,
          avatarUrl,
          bio,
          experienceLevel,
          languages: selectedLangs,
          favouriteLanguage: selectedLangs[0] ?? "TypeScript",
          developerRole,
          onboardingCompleted: true,
        }),
      });
      if (!profileRes.ok) {
        const d = (await profileRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error ?? "Failed to save profile.");
      }

      await fetch("/api/users/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: editorTheme,
          fontSize,
          editorLayout,
          defaultLanguage: (selectedLangs[0] ?? "typescript").toLowerCase(),
        }),
      });

      if (editorTheme === "light" || editorTheme === "dark") {
        setTheme(editorTheme);
      }

      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete onboarding.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthShell
      title="Welcome to AetherCode"
      subtitle={`Step ${step} of 6 — tailor your developer identity, editor theme, and default workspace preferences.`}
    >
      <Card className="border-border bg-card shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <Badge variant="outline">Step {step} / 6</Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleFinish}
              disabled={saving}
              className="text-xs text-muted-foreground"
            >
              <SkipForward className="mr-1 size-3.5" />
              Skip & Finish
            </Button>
          </div>
          <CardTitle>
            {step === 2 && "Email Verification"}
            {step === 3 && "Developer Profile Setup"}
            {step === 4 && "Editor & IDE Preferences"}
            {step === 5 && "Select Developer Role"}
            {step === 6 && "Ready to Build"}
          </CardTitle>
          <CardDescription>
            {step === 2 && `Account created for ${initialEmail}.`}
            {step === 3 && "Configure how teammates and visitors see your developer card."}
            {step === 4 && "Customize your Monaco editor theme, font scale, and layout."}
            {step === 5 && "Pick the role that best matches your current focus."}
            {step === 6 && "Everything is saved to your account across devices."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-secondary/40 p-4 text-xs">
                <div className="flex items-center gap-2 font-medium">
                  <Mail className="size-4 text-[var(--accent-orange)]" />
                  {emailVerified
                    ? "Email verified!"
                    : emailDeliveryConfigured
                      ? "Check your inbox for a verification link"
                      : "Verification email optional (RESEND_API_KEY not configured)"}
                </div>
                <p className="mt-1 text-muted-foreground">
                  {emailVerified
                    ? `${initialEmail} is confirmed.`
                    : `Target email: ${initialEmail}. You can verify later inside Account Settings.`}
                </p>
              </div>
              {emailDeliveryConfigured && !emailVerified && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResendVerification}
                >
                  Resend verification email
                </Button>
              )}
              {resendState && (
                <p className="text-xs text-muted-foreground">{resendState}</p>
              )}
            </div>
          )}

          {step === 3 && (
            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Display name</FieldLabel>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ada Lovelace"
                  />
                </Field>
                <Field>
                  <FieldLabel>Username</FieldLabel>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ada_dev"
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Avatar image URL (optional)</FieldLabel>
                <Input
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://avatars.githubusercontent.com/..."
                />
              </Field>
              <Field>
                <FieldLabel>Bio</FieldLabel>
                <Input
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Building full-stack tools & AI workflows"
                />
              </Field>
              <Field>
                <FieldLabel>Programming experience</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  {EXPERIENCE_LEVELS.map((lvl) => (
                    <Button
                      key={lvl}
                      type="button"
                      size="sm"
                      variant={experienceLevel === lvl ? "default" : "outline"}
                      onClick={() => setExperienceLevel(lvl)}
                    >
                      {lvl}
                    </Button>
                  ))}
                </div>
              </Field>
            </FieldGroup>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium">Preferred languages</p>
                <div className="flex flex-wrap gap-2">
                  {LANGUAGE_CHOICES.map((lang) => {
                    const active = selectedLangs.includes(lang);
                    return (
                      <Button
                        key={lang}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        className={
                          active
                            ? "bg-[var(--accent-orange)] text-white hover:opacity-90"
                            : ""
                        }
                        onClick={() => toggleLanguage(lang)}
                      >
                        {lang}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-medium">Editor Theme</p>
                  <div className="flex gap-2">
                    {(["dark", "light", "system"] as const).map((t) => (
                      <Button
                        key={t}
                        type="button"
                        size="sm"
                        variant={editorTheme === t ? "default" : "outline"}
                        onClick={() => setEditorTheme(t)}
                      >
                        {t[0].toUpperCase() + t.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium">IDE Layout</p>
                  <div className="flex gap-2">
                    {(["standard", "zen", "compact"] as const).map((l) => (
                      <Button
                        key={l}
                        type="button"
                        size="sm"
                        variant={editorLayout === l ? "default" : "outline"}
                        onClick={() => setEditorLayout(l)}
                      >
                        {l[0].toUpperCase() + l.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium">Editor Font Size</span>
                  <span className="font-mono text-muted-foreground">
                    {fontSize}px
                  </span>
                </div>
                <Slider
                  value={[fontSize]}
                  min={12}
                  max={20}
                  step={1}
                  onValueChange={(vals) => {
                    const first = Array.isArray(vals) ? vals[0] : vals;
                    if (typeof first === "number") setFontSize(first);
                  }}
                />
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEVELOPER_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setDeveloperRole(role)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                    developerRole === role
                      ? "border-[var(--accent-orange)] bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                      : "border-border bg-background hover:bg-secondary"
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          )}

          {step === 6 && (
            <div className="space-y-3 rounded-lg border border-border bg-secondary/35 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <CheckCircle2 className="size-4 text-emerald-500" />
                Summary
              </div>
              <p>Display Name: {displayName || initialDisplayName}</p>
              <p>Username: @{username || initialUsername}</p>
              <p>Role: {developerRole} ({experienceLevel})</p>
              <p>Languages: {selectedLangs.join(", ") || "None"}</p>
              <p>
                Theme / Layout: {editorTheme} · {editorLayout} · {fontSize}px
              </p>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={step <= 2}
              onClick={() => setStep((s) => Math.max(2, s - 1))}
            >
              Back
            </Button>
            {step < 6 ? (
              <Button
                type="button"
                onClick={() => setStep((s) => Math.min(6, s + 1))}
                className="bg-[var(--accent-orange)] text-white hover:opacity-90"
              >
                Continue
                <ArrowRight className="ml-1.5 size-4" />
              </Button>
            ) : (
              <Button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className="bg-[var(--accent-orange)] text-white hover:opacity-90"
              >
                {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
                Complete Onboarding
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
