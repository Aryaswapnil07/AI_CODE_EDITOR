"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CreditCard,
  ExternalLink,
  Eye,
  Link2,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  Sliders,
  User,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsProvider } from "@/state/SettingsContext";
import { SettingsPreferencesSection } from "./SettingsPreferencesSection";
import { SettingsProfileSection } from "./SettingsProfileSection";
import { SettingsSecuritySection } from "./SettingsSecuritySection";
import type { AccountDashboardData } from "./types";

export type SettingsSectionId =
  | "profile"
  | "security"
  | "sessions"
  | "preferences"
  | "connected-accounts"
  | "privacy"
  | "billing";

const NAV_ITEMS: Array<{
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "profile", label: "Profile & Developer Info", icon: User },
  { id: "security", label: "Security, 2FA & Passkeys", icon: ShieldCheck },
  { id: "sessions", label: "Sessions & Activity", icon: MonitorSmartphone },
  { id: "connected-accounts", label: "Connected Accounts", icon: Link2 },
  { id: "preferences", label: "IDE, AI & Notifications", icon: Sliders },
  { id: "privacy", label: "Privacy, Export & Delete", icon: Eye },
  { id: "billing", label: "Subscription & Quotas", icon: CreditCard },
];

function SettingsInner({
  section,
  initialData,
}: {
  section: SettingsSectionId;
  initialData: AccountDashboardData;
}) {
  const router = useRouter();
  const [data, setData] = useState(initialData);

  const handleRefresh = useCallback(async () => {
    const res = await fetch("/api/users/me");
    if (res.ok) {
      const next = (await res.json()) as AccountDashboardData;
      setData(next);
    }
  }, []);

  const handleLogoutAll = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/dashboard");
    router.refresh();
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Workspaces
            </Link>
            <span className="text-sm font-semibold">Account Settings</span>
            <Badge variant="outline" className="hidden sm:inline-flex">
              {data.user.email}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            {data.user.username && (
              <Link
                href={`/profile/${data.user.username}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs hover:border-[var(--accent-orange)]"
              >
                @{data.user.username}
                <ExternalLink className="size-3" />
              </Link>
            )}
            <ThemeToggle compact />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleLogoutAll}
            >
              <LogOut className="mr-1.5 size-3.5" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12">
        <aside className="space-y-1.5 lg:col-span-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <Link
                key={item.id}
                href={`/settings/${item.id}`}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--accent-orange)] bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                    : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Icon className="size-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </aside>

        <section className="lg:col-span-9">
          {section === "profile" && (
            <SettingsProfileSection data={data} onRefresh={handleRefresh} />
          )}
          {(section === "security" ||
            section === "sessions" ||
            section === "connected-accounts") && (
            <SettingsSecuritySection
              section={section}
              data={data}
              onRefresh={handleRefresh}
            />
          )}
          {(section === "preferences" ||
            section === "privacy" ||
            section === "billing") && (
            <SettingsPreferencesSection
              section={section}
              data={data}
              onRefresh={handleRefresh}
            />
          )}
        </section>
      </div>
    </div>
  );
}

export function SettingsShell({
  section,
  initialData,
}: {
  section: SettingsSectionId;
  initialData: AccountDashboardData;
}) {
  return (
    <SettingsProvider>
      <SettingsInner section={section} initialData={initialData} />
    </SettingsProvider>
  );
}
