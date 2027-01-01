import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Support",
  description:
    "Contact support, inspect runtime health, or troubleshoot local Ollama & WebContainer workspaces in AetherCode.",
};

export default function SupportPage() {
  const supportEmail = process.env.SUPPORT_EMAIL?.trim() || "support@aethercode.example";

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
            Support & Status
          </span>
        </div>

        <h1 className="text-3xl font-bold tracking-tight">Support & Contact</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Need help with account access, WebContainer previews, or AI configuration?
          Reach out or check diagnostics below.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              Support Email
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Set the server <code className="font-mono text-xs">SUPPORT_EMAIL</code>{" "}
              environment variable to display your live team inbox.
            </p>
            <a
              href={`mailto:${supportEmail}`}
              className="mt-3 inline-block font-mono text-sm text-primary hover:underline"
            >
              {supportEmail}
            </a>
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              Service Diagnostics
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Verify database connectivity and runtime health at the live status
              endpoint.
            </p>
            <Link
              href="/api/health"
              className="mt-3 inline-block font-mono text-sm text-primary hover:underline"
            >
              GET /api/health
            </Link>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 sm:col-span-2">
            <h2 className="text-base font-semibold text-foreground">
              Account & Legal Quick Links
            </h2>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <Link href="/settings/security" className="text-primary hover:underline">
                Security & 2FA
              </Link>
              <Link href="/settings/privacy" className="text-primary hover:underline">
                Data Export & Account Deletion
              </Link>
              <Link href="/privacy" className="text-primary hover:underline">
                Privacy Policy
              </Link>
              <Link href="/terms" className="text-primary hover:underline">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
