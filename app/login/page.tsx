import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { LoginClient } from "@/components/auth/LoginClient";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
          Loading sign-in...
        </div>
      }
    >
      <LoginClient />
    </Suspense>
  );
}
