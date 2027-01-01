import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { TwoFactorClient } from "@/components/auth/TwoFactorClient";

export const metadata: Metadata = {
  title: "Two-Factor Verification",
  description: "Complete 2FA verification using TOTP, Email OTP, or a recovery code.",
};

export default function TwoFactorPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading verification...
        </div>
      }
    >
      <TwoFactorClient />
    </Suspense>
  );
}
