"use client";

export function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isWebAuthnBrowserSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    Boolean(navigator.credentials)
  );
}

export async function registerBrowserPasskey(deviceName: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!isWebAuthnBrowserSupported()) {
    return { ok: false, error: "WebAuthn passkeys are not supported in this browser." };
  }

  const optRes = await fetch("/api/auth/passkeys/register");
  if (!optRes.ok) {
    const err = (await optRes.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: err.error ?? "Unable to start passkey setup." };
  }

  const opts = (await optRes.json()) as {
    challenge: string;
    rp: PublicKeyCredentialRpEntity;
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    timeout: number;
    attestation: AttestationConveyancePreference;
    authenticatorSelection: AuthenticatorSelectionCriteria;
    excludeCredentials: Array<{ type: "public-key"; id: string }>;
  };

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToUint8Array(opts.challenge),
      rp: opts.rp,
      user: {
        id: base64UrlToUint8Array(opts.user.id),
        name: opts.user.name,
        displayName: opts.user.displayName,
      },
      pubKeyCredParams: opts.pubKeyCredParams,
      timeout: opts.timeout,
      attestation: opts.attestation,
      authenticatorSelection: opts.authenticatorSelection,
      excludeCredentials: opts.excludeCredentials.map((c) => ({
        type: "public-key",
        id: base64UrlToUint8Array(c.id),
      })),
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    return { ok: false, error: "Passkey prompt was dismissed." };
  }

  const response = cred.response as AuthenticatorAttestationResponse;
  const transports =
    typeof response.getTransports === "function" ? response.getTransports() : [];

  const finishRes = await fetch("/api/auth/passkeys/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challengeToken: opts.challenge,
      deviceName,
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject),
      transports,
    }),
  });

  if (!finishRes.ok) {
    const err = (await finishRes.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: err.error ?? "Passkey verification failed." };
  }

  return { ok: true };
}

export async function loginWithBrowserPasskey(
  rememberDevice = true
): Promise<{ ok: boolean; error?: string }> {
  if (!isWebAuthnBrowserSupported()) {
    return { ok: false, error: "WebAuthn passkeys are not supported in this browser." };
  }

  const optRes = await fetch("/api/auth/passkeys/login");
  if (!optRes.ok) {
    return { ok: false, error: "Unable to initialize passkey login." };
  }
  const opts = (await optRes.json()) as {
    challenge: string;
    rpId: string;
    timeout: number;
    userVerification: UserVerificationRequirement;
  };

  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(opts.challenge),
      rpId: opts.rpId,
      timeout: opts.timeout,
      userVerification: opts.userVerification,
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    return { ok: false, error: "Passkey sign-in cancelled." };
  }

  const response = cred.response as AuthenticatorAssertionResponse;
  const finishRes = await fetch("/api/auth/passkeys/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challengeToken: opts.challenge,
      credentialId: cred.id,
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      rememberDevice,
    }),
  });

  if (!finishRes.ok) {
    const err = (await finishRes.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: err.error ?? "Passkey authentication failed." };
  }
  return { ok: true };
}
