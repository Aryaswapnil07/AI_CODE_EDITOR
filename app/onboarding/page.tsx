import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { OnboardingWizard } from "@/components/auth/OnboardingWizard";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured } from "@/lib/mailer";

async function OnboardingLoader() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: {
      email: true,
      username: true,
      name: true,
      emailVerifiedAt: true,
    },
  });
  if (!dbUser) redirect("/login");

  return (
    <OnboardingWizard
      initialEmail={dbUser.email}
      initialUsername={dbUser.username ?? dbUser.email.split("@")[0]}
      initialDisplayName={dbUser.name ?? dbUser.email.split("@")[0]}
      emailVerified={Boolean(dbUser.emailVerifiedAt)}
      emailDeliveryConfigured={isEmailDeliveryConfigured()}
    />
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading onboarding...
        </div>
      }
    >
      <OnboardingLoader />
    </Suspense>
  );
}
