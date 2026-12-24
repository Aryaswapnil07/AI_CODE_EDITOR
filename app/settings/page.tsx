import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import type { AccountDashboardData } from "@/components/settings/types";
import { getSessionUser } from "@/lib/auth";
import { ensureUserBootstrapRecords } from "@/lib/sessionManager";
import { loadFullAccountData } from "@/lib/userService";

async function SettingsDefaultLoader() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  await ensureUserBootstrapRecords(user.id, { displayName: user.name });
  const data = await loadFullAccountData(user.id);
  if (!data) redirect("/login");
  return (
    <SettingsShell
      section="profile"
      initialData={data as unknown as AccountDashboardData}
    />
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading account settings...
        </div>
      }
    >
      <SettingsDefaultLoader />
    </Suspense>
  );
}
