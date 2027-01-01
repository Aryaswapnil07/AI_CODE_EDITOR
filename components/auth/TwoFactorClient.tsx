"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";

export function TwoFactorClient() {
  const router = useRouter();
  const params = useSearchParams();
  const challengeToken = params.get("challenge") ?? "";
  const [method, setMethod] = useState<"totp" | "email_otp" | "recovery_code">(
    "totp"
  );
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, method, code }),
      });
      const d = (await res.json()) as { verified?: boolean; error?: string };
      if (!res.ok || !d.verified) {
        throw new Error(d.error ?? "Invalid verification code.");
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Two-Factor Challenge"
      subtitle="Verify your identity with your authenticator app, email OTP, or backup recovery code."
    >
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-[var(--accent-orange)]" />
            2FA Verification
          </CardTitle>
          <CardDescription>
            {challengeToken
              ? "Select a verification method below."
              : "Start from the sign-in page or configure 2FA inside Security Settings."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!challengeToken ? (
            <div className="flex gap-2">
              <Button render={<Link href="/login" />} nativeButton={false}>
                Sign In
              </Button>
              <Button
                render={<Link href="/settings/security" />}
                nativeButton={false}
                variant="outline"
              >
                Security Settings
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {error}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {(["totp", "email_otp", "recovery_code"] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={method === m ? "default" : "outline"}
                    onClick={() => {
                      setMethod(m);
                      setCode("");
                    }}
                  >
                    {m === "totp"
                      ? "Authenticator App"
                      : m === "email_otp"
                        ? "Email OTP"
                        : "Recovery Code"}
                  </Button>
                ))}
              </div>
              <Field>
                <FieldLabel htmlFor="twofactor-code">Verification code</FieldLabel>
                {method === "recovery_code" ? (
                  <Input
                    id="twofactor-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="XXXX-XXXX"
                    required
                  />
                ) : (
                  <InputOTP
                    id="twofactor-code"
                    maxLength={6}
                    value={code}
                    onChange={setCode}
                    aria-label="6-digit 2FA verification code"
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                )}
              </Field>
              <Button
                type="submit"
                disabled={loading}
                className="bg-[var(--accent-orange)] text-white hover:opacity-90"
              >
                {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
                Verify
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </AuthShell>
  );
}
