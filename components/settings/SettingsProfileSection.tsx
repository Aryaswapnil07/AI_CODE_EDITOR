"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Loader2, Save, User } from "lucide-react";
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { AccountDashboardData } from "./types";

function joinTags(arr: string[] | undefined): string {
  return (arr ?? []).join(", ");
}

function splitTags(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export function SettingsProfileSection({
  data,
  onRefresh,
}: {
  data: AccountDashboardData;
  onRefresh: () => Promise<void>;
}) {
  const p = data.profile;

  const [fullName, setFullName] = useState(data.user.name ?? "");
  const [displayName, setDisplayName] = useState(p?.displayName ?? data.user.name ?? "");
  const [username, setUsername] = useState(data.user.username ?? "");
  const [email, setEmail] = useState(data.user.email);
  const [emailPassword, setEmailPassword] = useState("");
  const [avatarUrl, setAvatarUrl] = useState(p?.avatarUrl ?? "");
  const [bio, setBio] = useState(p?.bio ?? "");
  const [location, setLocation] = useState(p?.location ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(p?.websiteUrl ?? "");
  const [portfolioUrl, setPortfolioUrl] = useState(p?.portfolioUrl ?? "");
  const [githubUrl, setGithubUrl] = useState(p?.githubUrl ?? "");
  const [linkedinUrl, setLinkedinUrl] = useState(p?.linkedinUrl ?? "");
  const [developerRole, setDeveloperRole] = useState(
    p?.developerRole ?? "Full-stack developer"
  );
  const [experienceLevel, setExperienceLevel] = useState(
    p?.experienceLevel ?? "Intermediate"
  );
  const [languagesText, setLanguagesText] = useState(joinTags(p?.languages));
  const [frameworksText, setFrameworksText] = useState(joinTags(p?.frameworks));
  const [skillsText, setSkillsText] = useState(joinTags(p?.skills));
  const [favouriteLanguage, setFavouriteLanguage] = useState(
    p?.favouriteLanguage ?? "TypeScript"
  );
  const [intro, setIntro] = useState(p?.intro ?? "");

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const emailChanged =
    email.trim().toLowerCase() !== data.user.email.toLowerCase();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          displayName,
          username: username || undefined,
          email: emailChanged ? email : undefined,
          currentPassword: emailChanged ? emailPassword : undefined,
          avatarUrl,
          bio,
          location,
          websiteUrl,
          portfolioUrl,
          githubUrl,
          linkedinUrl,
          developerRole,
          experienceLevel,
          languages: splitTags(languagesText),
          frameworks: splitTags(frameworksText),
          skills: splitTags(skillsText),
          favouriteLanguage,
          intro,
        }),
      });
      const out = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(out.error ?? "Failed to update profile.");
      setEmailPassword("");
      await onRefresh();
      setMsg("Developer profile saved.");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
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

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <User className="size-4 text-[var(--accent-orange)]" />
              General & Personal Information
            </CardTitle>
            <CardDescription>
              Manage your unique username, email identity, avatar, and social URLs.
            </CardDescription>
          </div>
          {data.user.username && (
            <Button
              render={<Link href={`/profile/${data.user.username}`} />}
              variant="outline"
              size="sm"
            >
              Public Profile
              <ExternalLink className="ml-1.5 size-3" />
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <FieldGroup>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Full name</FieldLabel>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel>Display name</FieldLabel>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Username</FieldLabel>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="your_handle"
                />
              </Field>
              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Email address</FieldLabel>
                  <Badge variant="outline" className="text-[10px]">
                    {data.user.emailVerifiedAt ? "Verified" : "Unverified"}
                  </Badge>
                </div>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            </div>
            {emailChanged && data.user.hasPassword && (
              <Field>
                <FieldLabel>Confirm password to change email</FieldLabel>
                <PasswordInput
                  value={emailPassword}
                  onChange={setEmailPassword}
                  required
                />
              </Field>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Avatar image URL</FieldLabel>
                <Input
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                />
              </Field>
              <Field>
                <FieldLabel>Location</FieldLabel>
                <Input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Bengaluru / Remote"
                />
              </Field>
            </div>
            <Field>
              <FieldLabel>Short Bio</FieldLabel>
              <Input
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Systems engineer & AI developer"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Website</FieldLabel>
                <Input
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://example.com"
                />
              </Field>
              <Field>
                <FieldLabel>Portfolio URL</FieldLabel>
                <Input
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://portfolio.example.com"
                />
              </Field>
              <Field>
                <FieldLabel>GitHub URL</FieldLabel>
                <Input
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/handle"
                />
              </Field>
              <Field>
                <FieldLabel>LinkedIn URL</FieldLabel>
                <Input
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/handle"
                />
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Developer Information</CardTitle>
          <CardDescription>
            Showcase your stack, frameworks, experience level, and role.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>Developer role</FieldLabel>
                <Input
                  value={developerRole}
                  onChange={(e) => setDeveloperRole(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>Experience level</FieldLabel>
                <Input
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>Favourite language</FieldLabel>
                <Input
                  value={favouriteLanguage}
                  onChange={(e) => setFavouriteLanguage(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel>Programming languages (comma-separated)</FieldLabel>
              <Input
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                placeholder="TypeScript, Python, Java, C"
              />
            </Field>
            <Field>
              <FieldLabel>Frameworks & Technologies</FieldLabel>
              <Input
                value={frameworksText}
                onChange={(e) => setFrameworksText(e.target.value)}
                placeholder="Next.js, React, FastAPI, Prisma"
              />
            </Field>
            <Field>
              <FieldLabel>Skills</FieldLabel>
              <Input
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Distributed Systems, Compilers, WebAssembly"
              />
            </Field>
            <Field>
              <FieldLabel>Developer Introduction</FieldLabel>
              <textarea
                value={intro}
                onChange={(e) => setIntro(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
                placeholder="Tell the developer community what you're building..."
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={saving}
          className="bg-[var(--accent-orange)] text-white hover:opacity-90"
        >
          {saving ? (
            <Loader2 className="mr-2 size-4 animate-spin" />
          ) : (
            <Save className="mr-2 size-4" />
          )}
          Save Profile
        </Button>
      </div>
    </form>
  );
}
