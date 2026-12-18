"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Application route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 text-center text-foreground">
      <div className="max-w-md space-y-5 rounded-2xl border border-border bg-card p-8 shadow-[0_0_40px_-15px_rgba(255,107,0,0.35)]">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-[#FF6B00]/40 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
          <AlertTriangle className="size-6" />
        </div>
        <div className="space-y-2">
          <p className="font-mono text-xs text-[var(--accent-orange-ink)]">
            Runtime Recovery
          </p>
          <h1 className="text-xl font-semibold tracking-tight">
            Something went wrong loading this route
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {error.message || "An unexpected error occurred. Try again or return to your workspaces."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#FF6B00] px-4 text-xs font-semibold text-[#050505] transition-opacity hover:opacity-90"
          >
            <RotateCcw className="size-3.5" />
            Try Again
          </button>
          <Link
            href="/"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:border-[#FF6B00]/60 hover:bg-secondary"
          >
            <ArrowLeft className="size-3.5" />
            Back to Workspaces
          </Link>
        </div>
      </div>
    </div>
  );
}
