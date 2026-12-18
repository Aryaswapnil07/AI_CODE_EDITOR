import { Suspense } from "react";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { ProfileClient } from "@/components/ProfileClient";
import { getSessionUser } from "@/lib/auth";
import { loadProfileSummary } from "@/lib/profileData";

async function ProfileDataLoader() {
  await connection();
  const user = await getSessionUser();
  const summary = await loadProfileSummary(user);
  return <ProfileClient initialData={summary} />;
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading profile...
        </div>
      }
    >
      <ProfileDataLoader />
    </Suspense>
  );
}
