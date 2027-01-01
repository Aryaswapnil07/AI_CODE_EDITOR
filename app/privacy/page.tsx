import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How AetherCode handles account records, IDE workspace files, cookies, and optional AI model providers.",
};

export default function PrivacyPage() {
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

        <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Review and customize this document with qualified legal counsel for
          your jurisdiction and operating entity before general public launch.
        </p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              1. Account & Workspace Data
            </h2>
            <p className="mt-2">
              When you register, AetherCode stores your name, email address,
              username, salted password hash, security preferences (2FA/passkeys),
              and saved IDE workspaces in its database. Guest workspaces created
              without signing in are linked via signed httpOnly cookies.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              2. Browser Execution & AI Requests
            </h2>
            <p className="mt-2">
              WebContainer code runs directly inside your browser. AI chat and
              inline completion requests use local Ollama (when configured on your
              device) or server-side Gemini/cloud providers when enabled by your
              deployment administrator. Avoid pasting production secrets into code
              prompts.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              3. Cookies, Logging & Analytics
            </h2>
            <p className="mt-2">
              AetherCode uses httpOnly session, refresh, and guest workspace
              cookies for authentication and security. Internal logs redact
              passwords, tokens, and authorization headers. Product analytics
              record only coarse activation events without prompt text or source
              code.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              4. Data Export & Account Deletion
            </h2>
            <p className="mt-2">
              Signed-in users can export their account data or permanently delete
              their account and private workspaces from{" "}
              <Link href="/settings/privacy" className="text-primary underline">
                Account Privacy Settings
              </Link>
              . Questions can be directed to our{" "}
              <Link href="/support" className="text-primary underline">
                Support page
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
