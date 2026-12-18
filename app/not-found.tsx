import Link from "next/link";
import { ArrowLeft, Code2, SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 text-center text-foreground">
      <div className="max-w-md space-y-5 rounded-2xl border border-border bg-card p-8 shadow-[0_0_40px_-15px_rgba(255,107,0,0.35)]">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-[#FF6B00]/40 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
          <SearchX className="size-6" />
        </div>
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--accent-orange-ink)]">
            <Code2 className="size-3.5" />
            <span>404 · Workspace Not Found</span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight">
            This route or workspace does not exist
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            The workspace may have been deleted, belong to another signed-in
            account, or the link may be outdated.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Link
            href="/"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#FF6B00] px-4 text-xs font-semibold text-[#050505] transition-opacity hover:opacity-90"
          >
            <ArrowLeft className="size-3.5" />
            Back to Workspaces
          </Link>
          <Link
            href="/profile"
            className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:border-[#FF6B00]/60 hover:bg-secondary"
          >
            Open Profile
          </Link>
        </div>
      </div>
    </div>
  );
}
