import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import {
  SettingsShell,
  type SettingsSectionId,
} from "@/components/settings/SettingsShell";
import type { AccountDashboardData } from "@/components/settings/types";
import { getSessionUser } from "@/lib/auth";
import { ensureUserBootstrapRecords } from "@/lib/sessionManager";
import { loadFullAccountData } from "@/lib/userService";

const VALID_SECTIONS = new Set<SettingsSectionId>([
  "profile",
  "security",
  "sessions",
  "preferences",
  "connected-accounts",
  "privacy",
  "billing",
]);

async function SettingsSectionLoader({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  await connection();
  const { section } = await params;
  if (!VALID_SECTIONS.has(section as SettingsSectionId)) {
    notFound();
  }

  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  await ensureUserBootstrapRecords(user.id, { displayName: user.name });
  const data = await loadFullAccountData(user.id);
  if (!data) redirect("/login");

  return (
    <SettingsShell
      section={section as SettingsSectionId}
      initialData={data as unknown as AccountDashboardData}
    />
  );
}

export default function SettingsSectionPage(props: {
  params: Promise<{ section: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading settings section...
        </div>
      }
    >
      <SettingsSectionLoader params={props.params} />
    </Suspense>
  );
}
