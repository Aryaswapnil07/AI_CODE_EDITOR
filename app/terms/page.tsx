import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing usage of the AetherCode online IDE workspace, AI tools, and developer accounts.",
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <div className="mb-8 flex items-center justify-between border-b border-border pb-4">
          <Link
            href="/"
            className="text-sm font-medium text-primary hover:underline"
          >
            Back to AetherCode
          </Link>
          <span className="font-mono text-xs text-muted-foreground">
            Draft for legal review
          </span>
        </div>

        <h1 className="text-3xl font-bold tracking-tight">Terms of Service</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Review and customize this document with legal counsel for your business
          entity, governing law, and service-level commitments before production
          launch.
        </p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              1. Acceptable Use
            </h2>
            <p className="mt-2">
              You retain ownership of code you author in AetherCode. You agree not
              to use the platform to abuse rate-limited APIs, bypass account
              boundaries, distribute malware, or infringe third-party rights.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              2. Account Security
            </h2>
            <p className="mt-2">
              You are responsible for safeguarding your credentials, recovery
              codes, and passkeys. Enable two-factor authentication in{" "}
              <Link href="/settings/security" className="text-primary underline">
                Security Settings
              </Link>{" "}
              to harden your account.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              3. AI Output & Service Availability
            </h2>
            <p className="mt-2">
              AI-generated suggestions and diffs are provided as developer
              assistance and should be reviewed and tested before use in critical
              systems. We may enforce fair-use limits to maintain reliability for
              all workspaces.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
