"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [status, setStatus] = useState<
    "idle" | "verifying" | "verified" | "error"
  >(token ? "verifying" : "idle");
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    if (!token) return;
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const d = (await r.json()) as { verified?: boolean; email?: string; error?: string };
        if (!r.ok || !d.verified) {
          throw new Error(d.error ?? "Verification failed.");
        }
        setStatus("verified");
        setMessage(`Verified ${d.email ?? "your email address"} successfully.`);
      })
      .catch((err) => {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Invalid verification link.");
      });
  }, [token]);

  const handleResend = async () => {
    setMessage("");
    const res = await fetch("/api/auth/resend-verification", { method: "POST" });
    const d = (await res.json()) as {
      sent?: boolean;
      alreadyVerified?: boolean;
      error?: string;
    };
    if (d.alreadyVerified) setMessage("Email is already verified.");
    else if (d.sent) setMessage("Verification email sent.");
    else setMessage(d.error ?? "Unable to resend verification email.");
  };

  return (
    <AuthShell
      title="Email verification"
      subtitle="Confirm ownership of your developer email address for recovery and notifications."
    >
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailCheck className="size-5 text-[var(--accent-orange)]" />
            Verify Email Address
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {status === "verifying" && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-[var(--accent-orange)]" />
              Verifying token...
            </div>
          )}
          {status === "verified" && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-500">
              <CheckCircle2 className="size-4" />
              {message}
            </div>
          )}
          {status === "error" && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-destructive">
              {message}
            </div>
          )}
          {status === "idle" && (
            <p className="text-muted-foreground">
              Open the verification link from your email inbox or resend a fresh link below.
            </p>
          )}
          {status !== "verified" && message && status === "idle" && (
            <p className="text-xs text-muted-foreground">{message}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {status !== "verified" && (
              <Button type="button" variant="outline" onClick={handleResend}>
                Resend Verification Email
              </Button>
            )}
            <Button
              render={<Link href="/dashboard" />}
              className="bg-[var(--accent-orange)] text-white hover:opacity-90"
            >
              Go to Dashboard
            </Button>
          </div>
        </CardContent>
      </Card>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
        </div>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
