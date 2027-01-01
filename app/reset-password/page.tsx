import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { ResetPasswordClient } from "@/components/auth/ResetPasswordClient";

export const metadata: Metadata = {
  title: "Reset Password",
  description: "Set a new password for your AetherCode developer account.",
};

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading reset form...
        </div>
      }
    >
      <ResetPasswordClient />
    </Suspense>
  );
}
