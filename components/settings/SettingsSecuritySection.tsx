"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  Activity,
  Check,
  Fingerprint,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlink,
} from "lucide-react";
import {
  PasswordInput,
  PasswordStrengthMeter,
} from "@/components/auth/PasswordStrengthMeter";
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
import {
  isWebAuthnBrowserSupported,
  registerBrowserPasskey,
} from "@/lib/webauthnClient";
import type { AccountDashboardData } from "./types";

interface SessionItem {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  trustedDevice: boolean;
  isCurrent: boolean;
  lastActiveAt: string;
  createdAt: string;
}

interface ActivityData {
  loginHistory: Array<{
    id: string;
    method: string;
    success: boolean;
    reason: string;
    deviceLabel: string;
    suspicious: boolean;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    event: string;
    detail: string;
    createdAt: string;
  }>;
}

export function SettingsSecuritySection({
  section,
  data,
  onRefresh,
}: {
  section: "security" | "sessions" | "connected-accounts";
  data: AccountDashboardData;
  onRefresh: () => Promise<void>;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPass, setSavingPass] = useState(false);

  // 2FA setup
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState("");
  const [busy2fa, setBusy2fa] = useState(false);

  // Passkey registration
  const [passkeyName, setPasskeyName] = useState("My Laptop / Security Key");
  const [busyPasskey, setBusyPasskey] = useState(false);

  // Sessions & login activity
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [activity, setActivity] = useState<ActivityData | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const loadSecurityFeeds = useCallback(async () => {
    const [sRes, aRes] = await Promise.all([
      fetch("/api/auth/sessions"),
      fetch("/api/auth/login-history"),
    ]);
    if (sRes.ok) {
      const sJson = (await sRes.json()) as { sessions: SessionItem[] };
      setSessions(sJson.sessions ?? []);
    }
    if (aRes.ok) {
      setActivity((await aRes.json()) as ActivityData);
    }
    setLoadingSessions(false);
  }, []);

  useEffect(() => {
    if (section !== "sessions" && section !== "security") return;
    let active = true;
    Promise.all([
      fetch("/api/auth/sessions"),
      fetch("/api/auth/login-history"),
    ])
      .then(async ([sRes, aRes]) => {
        if (!active) return;
        if (sRes.ok) {
          const sJson = (await sRes.json()) as { sessions: SessionItem[] };
          setSessions(sJson.sessions ?? []);
        }
        if (aRes.ok) {
          setActivity((await aRes.json()) as ActivityData);
        }
      })
      .finally(() => {
        if (active) setLoadingSessions(false);
      });
    return () => {
      active = false;
    };
  }, [section]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    if (newPassword !== confirmPassword) {
      setErr("New passwords do not match.");
      return;
    }
    setSavingPass(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword,
          newPassword,
        }),
      });
      const out = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(out.error ?? "Failed to update password.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMsg("Password updated and other active sessions revoked.");
      await loadSecurityFeeds();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Password update failed.");
    } finally {
      setSavingPass(false);
    }
  };

  const handleStart2fa = async () => {
    setBusy2fa(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/2fa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emailOtpEnabled: data.security.emailDeliveryConfigured,
        }),
      });
      const d = (await res.json()) as {
        secret?: string;
        otpauthUri?: string;
        error?: string;
      };
      if (!res.ok || !d.secret) throw new Error(d.error ?? "2FA init failed.");
      setTotpSecret(d.secret);
      setOtpauthUri(d.otpauthUri ?? null);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to initialize 2FA.");
    } finally {
      setBusy2fa(false);
    }
  };

  const handleVerify2faSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy2fa(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpVerifyCode, method: "totp" }),
      });
      const d = (await res.json()) as {
        enabled?: boolean;
        recoveryCodes?: string[];
        error?: string;
      };
      if (!res.ok || !d.enabled) throw new Error(d.error ?? "Invalid code.");
      setTotpSecret(null);
      setOtpauthUri(null);
      setTotpVerifyCode("");
      setRecoveryCodes(d.recoveryCodes ?? []);
      setMsg("Two-factor authentication enabled! Save your recovery codes.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Verification failed.");
    } finally {
      setBusy2fa(false);
    }
  };

  const handleDisable2fa = async () => {
    setBusy2fa(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: disablePassword }),
      });
      const d = (await res.json()) as { disabled?: boolean; error?: string };
      if (!res.ok || !d.disabled) throw new Error(d.error ?? "Failed to disable 2FA.");
      setDisablePassword("");
      setRecoveryCodes(null);
      setMsg("Two-factor authentication disabled.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Unable to disable 2FA.");
    } finally {
      setBusy2fa(false);
    }
  };

  const handleRegenRecovery = async () => {
    setBusy2fa(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/2fa/recovery-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: disablePassword }),
      });
      const d = (await res.json()) as { recoveryCodes?: string[]; error?: string };
      if (!res.ok || !d.recoveryCodes) {
        throw new Error(d.error ?? "Password confirmation required.");
      }
      setRecoveryCodes(d.recoveryCodes);
      setDisablePassword("");
      setMsg("Generated 8 fresh recovery codes (previous codes invalidated).");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Regeneration failed.");
    } finally {
      setBusy2fa(false);
    }
  };

  const handleAddPasskey = async () => {
    setBusyPasskey(true);
    setErr(null);
    setMsg(null);
    const res = await registerBrowserPasskey(passkeyName);
    setBusyPasskey(false);
    if (!res.ok) {
      setErr(res.error ?? "Passkey setup failed.");
      return;
    }
    setMsg("Passkey registered!");
    await onRefresh();
  };

  const handleDeletePasskey = async (id: string) => {
    const res = await fetch(`/api/auth/passkeys/${id}`, { method: "DELETE" });
    if (res.ok) {
      setMsg("Passkey removed.");
      await onRefresh();
    }
  };

  const handleRevokeSession = async (id: string) => {
    await fetch(`/api/auth/sessions/${id}`, { method: "DELETE" });
    await loadSecurityFeeds();
  };

  const handleTrustToggle = async (id: string, nextVal: boolean) => {
    await fetch(`/api/auth/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trustedDevice: nextVal }),
    });
    await loadSecurityFeeds();
  };

  const handleRevokeAllOther = async () => {
    await fetch("/api/auth/sessions", { method: "DELETE" });
    setMsg("Signed out of all other devices.");
    await loadSecurityFeeds();
  };

  const handleUnlinkOAuth = async (provider: string) => {
    setErr(null);
    const res = await fetch(`/api/auth/oauth/${provider}`, { method: "DELETE" });
    const d = (await res.json()) as { unlinked?: boolean; error?: string };
    if (!res.ok) {
      setErr(d.error ?? "Unable to disconnect provider.");
      return;
    }
    setMsg(`Disconnected ${provider}.`);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {msg && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
          <Check className="size-3.5" />
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {err}
        </div>
      )}

      {section === "connected-accounts" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="size-4 text-[var(--accent-orange)]" />
              Connected Social & Developer Accounts
            </CardTitle>
            <CardDescription>
              Link or unlink OAuth 2.0 / OIDC identities for single sign-on.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.security.availableOAuthProviders.map((provider) => {
              const linked = data.security.connectedAccounts.find(
                (a) => a.provider === provider.id
              );
              return (
                <div
                  key={provider.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-foreground">{provider.name}</p>
                    <p className="text-muted-foreground">
                      {linked
                        ? `Connected as ${linked.email ?? linked.displayName ?? "Verified account"}`
                        : provider.configured
                          ? "Not connected"
                          : `Requires ${provider.id.toUpperCase()}_CLIENT_ID & SECRET env vars`}
                    </p>
                  </div>
                  {linked ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleUnlinkOAuth(provider.id)}
                    >
                      <Unlink className="mr-1.5 size-3.5" />
                      Disconnect
                    </Button>
                  ) : provider.configured ? (
                    <a
                      href={`/api/auth/oauth/${provider.id}`}
                      className="inline-flex h-8 items-center rounded-md bg-[var(--accent-orange)] px-3 text-xs font-medium text-white hover:opacity-90"
                    >
                      Connect {provider.name}
                    </a>
                  ) : (
                    <Badge variant="outline">Unconfigured</Badge>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {section === "security" && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="size-4 text-[var(--accent-orange)]" />
                Password Management
              </CardTitle>
              <CardDescription>
                {data.user.passwordUpdatedAt
                  ? `Last changed ${formatDistanceToNow(new Date(data.user.passwordUpdatedAt), { addSuffix: true })}`
                  : "Rotating your password automatically invalidates other active sessions."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handlePasswordChange} className="space-y-3">
                <FieldGroup>
                  <Field>
                    <FieldLabel>Current password</FieldLabel>
                    <PasswordInput
                      value={currentPassword}
                      onChange={setCurrentPassword}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel>New password</FieldLabel>
                    <PasswordInput
                      value={newPassword}
                      onChange={setNewPassword}
                      required
                    />
                    <PasswordStrengthMeter
                      password={newPassword}
                      email={data.user.email}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Confirm new password</FieldLabel>
                    <PasswordInput
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      required
                    />
                  </Field>
                </FieldGroup>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingPass}
                  className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                >
                  {savingPass && <Loader2 className="mr-2 size-3.5 animate-spin" />}
                  Update Password
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="size-4 text-[var(--accent-orange)]" />
                    Two-Factor Authentication (2FA)
                  </CardTitle>
                  <CardDescription>
                    Protect sign-in with RFC 6238 Authenticator App TOTP and single-use backup codes.
                  </CardDescription>
                </div>
                <Badge
                  variant={data.security.twoFactorEnabled ? "default" : "outline"}
                >
                  {data.security.twoFactorEnabled ? "Enabled" : "Disabled"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {!data.security.twoFactorEnabled && !totpSecret && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy2fa}
                  onClick={handleStart2fa}
                  className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                >
                  Enable Authenticator 2FA
                </Button>
              )}

              {totpSecret && (
                <form
                  onSubmit={handleVerify2faSetup}
                  className="space-y-3 rounded-lg border border-border bg-secondary/35 p-4"
                >
                  <p className="text-xs font-medium">
                    1. Add this setup key to Google Authenticator, 1Password, or Authy:
                  </p>
                  <code className="block break-all rounded bg-background px-3 py-2 font-mono text-xs">
                    {totpSecret}
                  </code>
                  {otpauthUri && (
                    <a
                      href={otpauthUri}
                      className="inline-block text-xs text-[var(--accent-orange-ink)] underline"
                    >
                      Open in Authenticator App
                    </a>
                  )}
                  <p className="text-xs font-medium pt-1">
                    2. Enter the 6-digit code to activate:
                  </p>
                  <InputOTP
                    maxLength={6}
                    value={totpVerifyCode}
                    onChange={setTotpVerifyCode}
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busy2fa || totpVerifyCode.length < 6}
                    className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                  >
                    Verify & Activate 2FA
                  </Button>
                </form>
              )}

              {recoveryCodes && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                  <p className="font-semibold">
                    Save these single-use backup recovery codes offline:
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 font-mono sm:grid-cols-4">
                    {recoveryCodes.map((c) => (
                      <span
                        key={c}
                        className="rounded bg-background px-2 py-1 text-center"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {data.security.twoFactorEnabled && (
                <div className="space-y-3 border-t border-border pt-3 text-xs">
                  <p className="text-muted-foreground">
                    Unused backup recovery codes remaining:{" "}
                    <span className="font-semibold text-foreground">
                      {data.security.unusedRecoveryCodesCount}
                    </span>
                  </p>
                  <div className="max-w-xs space-y-2">
                    <FieldLabel>
                      Enter current password for sensitive 2FA changes
                    </FieldLabel>
                    <PasswordInput
                      value={disablePassword}
                      onChange={setDisablePassword}
                      placeholder="Current password"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy2fa}
                      onClick={handleRegenRecovery}
                    >
                      Regenerate Recovery Codes
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy2fa}
                      onClick={handleDisable2fa}
                    >
                      Disable 2FA
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Fingerprint className="size-4 text-[var(--accent-orange)]" />
                WebAuthn Passkeys & Security Keys
              </CardTitle>
              <CardDescription>
                Register platform biometrics or FIDO2 hardware keys for passwordless login.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  value={passkeyName}
                  onChange={(e) => setPasskeyName(e.target.value)}
                  className="max-w-xs"
                  placeholder="Passkey device name"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busyPasskey || !isWebAuthnBrowserSupported()}
                  onClick={handleAddPasskey}
                  className="bg-[var(--accent-orange)] text-white hover:opacity-90"
                >
                  {busyPasskey && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                  Register Passkey
                </Button>
              </div>
              {data.security.passkeys.length > 0 && (
                <div className="space-y-2 pt-2">
                  {data.security.passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs"
                    >
                      <div>
                        <p className="font-medium">{pk.deviceName}</p>
                        <p className="text-muted-foreground">
                          Added {new Date(pk.createdAt).toLocaleDateString()}
                          {pk.lastUsedAt
                            ? ` · Last used ${formatDistanceToNow(new Date(pk.lastUsedAt), { addSuffix: true })}`
                            : ""}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDeletePasskey(pk.id)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {(section === "sessions" || section === "security") && (
        <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <MonitorSmartphone className="size-4 text-[var(--accent-orange)]" />
                  Active Login Sessions & Trusted Devices
                </CardTitle>
                <CardDescription>
                  Revoke individual devices or sign out everywhere else.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRevokeAllOther}
              >
                <LogOut className="mr-1.5 size-3.5" />
                Sign out other devices
              </Button>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {loadingSessions ? (
                <p className="text-muted-foreground">Loading sessions...</p>
              ) : sessions.length === 0 ? (
                <p className="text-muted-foreground">No tracked DB sessions yet.</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{s.deviceLabel}</span>
                        {s.isCurrent && (
                          <Badge className="bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]">
                            Current
                          </Badge>
                        )}
                        {s.trustedDevice && (
                          <Badge variant="outline">Trusted</Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        Active{" "}
                        {formatDistanceToNow(new Date(s.lastActiveAt), {
                          addSuffix: true,
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleTrustToggle(s.id, !s.trustedDevice)}
                      >
                        {s.trustedDevice ? "Untrust" : "Trust Device"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleRevokeSession(s.id)}
                      >
                        Revoke
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="size-4 text-[var(--accent-orange)]" />
                Login Activity & Security Audit Log
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-2">
                {(activity?.loginHistory ?? []).slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded border border-border px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      {item.suspicious && (
                        <ShieldAlert className="size-3.5 text-amber-500" />
                      )}
                      <span>
                        <strong>{item.method}</strong> · {item.deviceLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={item.success ? "outline" : "destructive"}>
                        {item.success ? "Success" : "Failed"}
                      </Badge>
                      <span className="text-muted-foreground">
                        {formatDistanceToNow(new Date(item.createdAt), {
                          addSuffix: true,
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {(activity?.auditLogs ?? []).length > 0 && (
                <div className="space-y-1.5 border-t border-border pt-3">
                  <p className="font-medium text-muted-foreground">
                    Audit Events
                  </p>
                  {activity?.auditLogs.slice(0, 6).map((a) => (
                    <div key={a.id} className="flex justify-between text-[11px]">
                      <span>
                        <code>{a.event}</code> — {a.detail}
                      </span>
                      <span className="text-muted-foreground">
                        {new Date(a.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
