import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class SsrfGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfGuardError";
  }
}

const DEFAULT_OLLAMA_URL = "http://localhost:11434";

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud IMDS
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.replace(/^\[|\]$/g, "").toLowerCase();
  const family = isIP(ip);
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (family === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // ULA fc00::/7
    if (ip.startsWith("fe80:") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true; // link-local fe80::/10
    }
    if (ip.startsWith("::ffff:")) {
      const mappedV4 = ip.slice(7);
      if (isIP(mappedV4) === 4) return isPrivateOrReservedIpv4(mappedV4);
    }
    return false;
  }
  return true;
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.endsWith(".localhost")
  );
}

/**
 * Validates a user-supplied or server-configured Ollama URL against SSRF risks.
 * - Allows only http/https without embedded credentials.
 * - Allows loopback only on port 11434 when running locally (or when explicitly configured in env).
 * - Blocks private, link-local, cloud metadata (169.254.169.254), and DNS-rebound internal IPs.
 */
export async function validateOllamaBaseUrl(
  override?: string
): Promise<string> {
  const serverDefault =
    process.env.OLLAMA_URL?.trim() || DEFAULT_OLLAMA_URL;
  const candidate = override?.trim() || serverDefault;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new SsrfGuardError("Invalid Ollama URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfGuardError("Only http and https Ollama URLs are permitted.");
  }

  if (parsed.username || parsed.password) {
    throw new SsrfGuardError("Credentials inside Ollama URL are not allowed.");
  }

  const effectivePort =
    parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  const normalized = `${parsed.origin}`;

  // Loopback is permitted ONLY on Ollama's standard port 11434 in local dev or when explicitly configured in server env
  if (isLoopbackHostname(parsed.hostname)) {
    const matchesServerEnv =
      normalized === new URL(serverDefault).origin;
    const isLocalAllowed =
      (process.env.NODE_ENV !== "production" || matchesServerEnv) &&
      effectivePort === "11434";

    if (!isLocalAllowed) {
      throw new SsrfGuardError(
        "Loopback Ollama URLs are restricted to port 11434 in local environments."
      );
    }
    return normalized;
  }

  // Require HTTPS for user-supplied remote Ollama servers in production
  if (
    process.env.NODE_ENV === "production" &&
    parsed.protocol !== "https:" &&
    normalized !== new URL(serverDefault).origin
  ) {
    throw new SsrfGuardError(
      "Remote Ollama URLs must use HTTPS in production."
    );
  }

  const hostIpCheck = isIP(parsed.hostname.replace(/^\[|\]$/g, ""));
  if (hostIpCheck !== 0) {
    if (isPrivateOrReservedIp(parsed.hostname)) {
      throw new SsrfGuardError(
        "Private or reserved IP addresses are blocked for Ollama URLs."
      );
    }
    return normalized;
  }

  // Resolve DNS to block hostnames pointing to internal/metadata IPs
  let resolved: Array<{ address: string }>;
  try {
    resolved = await lookup(parsed.hostname, { all: true });
  } catch {
    throw new SsrfGuardError("Unable to resolve Ollama hostname.");
  }

  if (resolved.length === 0 || resolved.some((r) => isPrivateOrReservedIp(r.address))) {
    throw new SsrfGuardError(
      "Resolved Ollama hostname points to a blocked private or internal IP."
    );
  }

  return normalized;
}
