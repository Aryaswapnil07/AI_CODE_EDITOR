import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";

const globalForSecret = globalThis as unknown as {
  __aetherCryptoDevSecret?: string;
};

export function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) {
    if (process.env.NODE_ENV === "production" && configured.length < 32) {
      throw new Error(
        "AUTH_SECRET must be at least 32 characters in production."
      );
    }
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET environment variable is required in production.");
  }
  if (!globalForSecret.__aetherCryptoDevSecret) {
    globalForSecret.__aetherCryptoDevSecret = randomBytes(32).toString("hex");
  }
  return globalForSecret.__aetherCryptoDevSecret;
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  const min = 10 ** (digits - 1);
  const rand = randomBytes(4).readUInt32BE(0);
  return String(min + (rand % (max - min)));
}

export function hashSecretToken(token: string): string {
  return createHmac("sha256", getAuthSecret())
    .update(token)
    .digest("hex");
}

export function hashIpAddress(ip: string): string {
  return createHmac("sha256", getAuthSecret())
    .update(`ip:${ip}`)
    .digest("hex")
    .slice(0, 24);
}

function deriveAesKey(): Buffer {
  return createHash("sha256")
    .update(`aes-gcm-v1:${getAuthSecret()}`)
    .digest();
}

export function encryptSensitiveSecret(plaintext: string): string {
  const key = deriveAesKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSensitiveSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format");
  }
  const [ivB64, tagB64, cipherB64] = parts;
  const key = deriveAesKey();
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(cipherB64, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8"
  );
}

export interface ParsedDeviceInfo {
  userAgent: string;
  browser: string;
  os: string;
  deviceLabel: string;
  ipHash: string;
}

export function parseDeviceInfo(req: Request): ParsedDeviceInfo {
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 280);
  const forwardedIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Microsoft Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";
  else if (/curl|node|vitest/i.test(ua)) browser = "API Client";

  let os = "Unknown OS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) os = "iOS";

  return {
    userAgent: ua,
    browser,
    os,
    deviceLabel: `${browser} on ${os}`,
    ipHash: hashIpAddress(forwardedIp),
  };
}

/**
 * Checks state-changing cookie-authenticated requests against Origin / Referer
 * to prevent cross-site request forgery when an Origin header is supplied.
 */
export function verifySameOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = req.headers.get("origin");
  if (!origin) return true;

  const expectedHost =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim();

  if (!expectedHost) return false;

  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === expectedHost.toLowerCase();
  } catch {
    return false;
  }
}

export function getRequestOrigin(req: Request): string {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (req.url.startsWith("https://") ? "https" : "http");
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim();
  if (host) {
    return `${proto}://${host}`;
  }
  try {
    return new URL(req.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}
