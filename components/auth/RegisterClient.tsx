"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, UserPlus } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import {
  PasswordInput,
  PasswordStrengthMeter,
} from "@/components/auth/PasswordStrengthMeter";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { validateUsername } from "@/lib/passwordStrength";

export function RegisterClient() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usernameValidation = username ? validateUsername(username) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          username,
          email,
          password,
          confirmPassword,
          acceptTerms,
        }),
      });
      const data = (await res.json()) as {
        user?: { id: string };
        error?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Unable to create account.");
      }
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Create your developer account"
      subtitle="Step 1 of onboarding: claim your unique developer username and unlock unlimited browser IDE workspaces."
    >
      <Card className="border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle>Create Account</CardTitle>
          <CardDescription>
            Followed by guided profile & IDE preference setup.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}

            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="reg-fullname">Full name</FieldLabel>
                  <Input
                    id="reg-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ada Lovelace"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="reg-username">Username</FieldLabel>
                  <Input
                    id="reg-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ada_dev"
                    required
                  />
                  {usernameValidation && (
                    <p
                      className={`text-[11px] ${
                        usernameValidation.valid
                          ? "text-emerald-500"
                          : "text-[var(--accent-orange-ink)]"
                      }`}
                    >
                      {usernameValidation.valid ? (
                        <span className="inline-flex items-center gap-1">
                          <Check className="size-3" /> /profile/{usernameValidation.normalized}
                        </span>
                      ) : (
                        usernameValidation.error
                      )}
                    </p>
                  )}
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="reg-email">Email address</FieldLabel>
                <Input
                  id="reg-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ada@example.com"
                  autoComplete="email"
                  required
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="reg-password">Password</FieldLabel>
                <PasswordInput
                  id="reg-password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  required
                />
                <PasswordStrengthMeter password={password} email={email} />
              </Field>

              <Field>
                <FieldLabel htmlFor="reg-confirm">Confirm password</FieldLabel>
                <PasswordInput
                  id="reg-confirm"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  autoComplete="new-password"
                  required
                />
                {confirmPassword && confirmPassword !== password && (
                  <p className="text-[11px] text-destructive">
                    Passwords do not match.
                  </p>
                )}
              </Field>
            </FieldGroup>

            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                required
                className="mt-0.5 accent-[var(--accent-orange)]"
              />
              <span>
                I accept the{" "}
                <span className="font-medium text-foreground">
                  Terms of Service
                </span>{" "}
                and{" "}
                <span className="font-medium text-foreground">
                  Privacy Policy
                </span>
                .
              </span>
            </label>

            <Button
              type="submit"
              disabled={loading || !acceptTerms}
              className="w-full bg-[var(--accent-orange)] text-white hover:opacity-90"
            >
              {loading ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <UserPlus className="mr-2 size-4" />
              )}
              Create Account & Continue
            </Button>
          </form>

          <p className="pt-4 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-[var(--accent-orange-ink)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
