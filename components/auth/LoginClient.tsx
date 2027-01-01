"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Fingerprint,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { PasswordInput } from "@/components/auth/PasswordStrengthMeter";
import { Badge } from "@/components/ui/badge";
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
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  isWebAuthnBrowserSupported,
  loginWithBrowserPasskey,
} from "@/lib/webauthnClient";

interface OAuthMeta {
  id: string;
  name: string;
  configured: boolean;
}

export function LoginClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error")
      ? `Sign-in notice: ${searchParams.get("error")?.replace(/_/g, " ")}`
      : null
  );
  const [notice, setNotice] = useState<string | null>(null);

  // 2FA challenge state
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [twoFactorMethods, setTwoFactorMethods] = useState<string[]>([]);
  const [twoFactorMethod, setTwoFactorMethod] = useState<
    "totp" | "email_otp" | "recovery_code"
  >("totp");
  const [twoFactorCode, setTwoFactorCode] = useState("");

  // Passwordless Email OTP / Magic link
  const [pwlessEmail, setPwlessEmail] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState("");

  // Capabilities from server
  const [oauthProviders, setOauthProviders] = useState<OAuthMeta[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [webAuthnSupported, setWebAuthnSupported] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        setWebAuthnSupported(isWebAuthnBrowserSupported());
        if (data) {
          setOauthProviders(data.oauthProviders ?? []);
          setEmailConfigured(Boolean(data.emailDeliveryConfigured));
        }
      })
      .catch(() => {
        if (active) setWebAuthnSupported(isWebAuthnBrowserSupported());
      });
    return () => {
      active = false;
    };
  }, []);

  const configuredOAuth = oauthProviders.filter((p) => p.configured);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password, rememberDevice }),
      });
      const data = (await res.json()) as {
        user?: { id: string };
        requiresTwoFactor?: boolean;
        challengeToken?: string;
        methods?: string[];
        onboardingCompleted?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Invalid credentials.");
      }

      if (data.requiresTwoFactor && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        const methods = data.methods ?? ["totp", "recovery_code"];
        setTwoFactorMethods(methods);
        setTwoFactorMethod(
          methods.includes("totp") ? "totp" : "recovery_code"
        );
        return;
      }

      router.push(data.onboardingCompleted === false ? "/onboarding" : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeToken,
          code: twoFactorCode,
          method: twoFactorMethod,
        }),
      });
      const data = (await res.json()) as { verified?: boolean; error?: string };
      if (!res.ok || !data.verified) {
        throw new Error(data.error ?? "Verification failed.");
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid 2FA code.");
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setLoading(true);
    setError(null);
    const res = await loginWithBrowserPasskey(rememberDevice);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? "Passkey authentication failed.");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  };

  const handleMagicLink = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: pwlessEmail }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to send magic link.");
      setNotice(data.message ?? "Magic link sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send magic link.");
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", email: pwlessEmail }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to request OTP.");
      setOtpRequested(true);
      setNotice(data.message ?? "Code sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          email: pwlessEmail,
          code: otpCode,
        }),
      });
      const data = (await res.json()) as { user?: unknown; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Invalid OTP code.");
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "OTP login failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to your workspace"
      subtitle="Access unlimited workspaces, persistent settings, passkeys, 2FA protection, and active device controls."
    >
      <Card className="border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle>
            {challengeToken ? "Two-Factor Verification" : "Welcome back"}
          </CardTitle>
          <CardDescription>
            {challengeToken
              ? "Complete verification with your authenticator app, email code, or recovery code."
              : "Sign in using your email or username, passkey, or passwordless email."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
              {notice}
            </div>
          )}

          {challengeToken ? (
            <form onSubmit={handleVerify2fa} className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {twoFactorMethods.map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={twoFactorMethod === m ? "default" : "outline"}
                    onClick={() => {
                      setTwoFactorMethod(m as "totp" | "email_otp" | "recovery_code");
                      setTwoFactorCode("");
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
                <FieldLabel>
                  {twoFactorMethod === "recovery_code"
                    ? "Backup Recovery Code (e.g. A1B2-C3D4)"
                    : "6-Digit Verification Code"}
                </FieldLabel>
                {twoFactorMethod === "recovery_code" ? (
                  <Input
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    placeholder="XXXX-XXXX"
                    required
                  />
                ) : (
                  <InputOTP
                    maxLength={6}
                    value={twoFactorCode}
                    onChange={(v) => setTwoFactorCode(v)}
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <InputOTPSlot key={idx} index={idx} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                )}
              </Field>
              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  disabled={loading}
                  className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                >
                  {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Verify & Sign In
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setChallengeToken(null);
                    setTwoFactorCode("");
                  }}
                >
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <Tabs defaultValue="password" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="password">Password</TabsTrigger>
                <TabsTrigger value="passwordless">Passkey / Email</TabsTrigger>
              </TabsList>

              <TabsContent value="password" className="pt-4">
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="login-identifier">
                        Email or username
                      </FieldLabel>
                      <Input
                        id="login-identifier"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="you@example.com or dev_handle"
                        autoComplete="username"
                        required
                      />
                    </Field>
                    <Field>
                      <div className="flex items-center justify-between">
                        <FieldLabel htmlFor="login-password">Password</FieldLabel>
                        <Link
                          href="/forgot-password"
                          className="text-xs text-[var(--accent-orange-ink)] hover:underline"
                        >
                          Forgot password?
                        </Link>
                      </div>
                      <PasswordInput
                        id="login-password"
                        value={password}
                        onChange={setPassword}
                        autoComplete="current-password"
                        required
                      />
                    </Field>
                  </FieldGroup>

                  <label
                    htmlFor="remember-device"
                    className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-muted-foreground"
                  >
                    <input
                      id="remember-device"
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                      className="size-4 accent-[var(--accent-orange)]"
                    />
                    Remember this device for 30 days
                  </label>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-[var(--accent-orange)] text-white hover:opacity-90"
                  >
                    {loading ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : (
                      <KeyRound className="mr-2 size-4" />
                    )}
                    Sign In
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="passwordless" className="space-y-4 pt-4">
                <div className="rounded-lg border border-border bg-secondary/35 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium">
                        WebAuthn Passkey / Biometrics
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Sign in with Touch ID, Face ID, Windows Hello, or hardware security key.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading || !webAuthnSupported}
                      onClick={handlePasskeyLogin}
                    >
                      <Fingerprint className="mr-1.5 size-3.5 text-[var(--accent-orange)]" />
                      Use Passkey
                    </Button>
                  </div>
                </div>

                <div className="space-y-3 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium">Email Magic Link or OTP</p>
                    {!emailConfigured && (
                      <Badge variant="outline" className="text-[10px]">
                        Requires RESEND_API_KEY
                      </Badge>
                    )}
                  </div>
                  <label htmlFor="pwless-email" className="sr-only">
                    Email address for magic link or OTP
                  </label>
                  <Input
                    id="pwless-email"
                    type="email"
                    value={pwlessEmail}
                    onChange={(e) => setPwlessEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading || !emailConfigured || !pwlessEmail}
                      onClick={handleMagicLink}
                    >
                      <Mail className="mr-1.5 size-3.5" />
                      Send Magic Link
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading || !emailConfigured || !pwlessEmail}
                      onClick={handleRequestOtp}
                    >
                      <Sparkles className="mr-1.5 size-3.5" />
                      Send 6-Digit OTP
                    </Button>
                  </div>

                  {otpRequested && (
                    <form onSubmit={handleVerifyOtp} className="space-y-2 pt-2">
                      <InputOTP
                        maxLength={6}
                        value={otpCode}
                        onChange={(v) => setOtpCode(v)}
                      >
                        <InputOTPGroup>
                          {[0, 1, 2, 3, 4, 5].map((idx) => (
                            <InputOTPSlot key={idx} index={idx} />
                          ))}
                        </InputOTPGroup>
                      </InputOTP>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={loading || otpCode.length < 6}
                        className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                      >
                        <ShieldCheck className="mr-1.5 size-3.5" />
                        Verify OTP
                      </Button>
                    </form>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          )}

          {!challengeToken && configuredOAuth.length > 0 && (
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Continue with OAuth
              </p>
              <div className="grid grid-cols-2 gap-2">
                {configuredOAuth.map((p) => (
                  <a
                    key={p.id}
                    href={`/api/auth/oauth/${p.id}`}
                    className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium transition-colors hover:border-[var(--accent-orange)] hover:bg-secondary"
                  >
                    {p.name}
                  </a>
                ))}
              </div>
            </div>
          )}

          <p className="pt-2 text-center text-xs text-muted-foreground">
            New to AetherCode?{" "}
            <Link
              href="/register"
              className="font-medium text-[var(--accent-orange-ink)] hover:underline"
            >
              Create developer account
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
