import { randomUUID } from "node:crypto";

type LogLevel = "info" | "warn" | "error";

const SENSITIVE_KEY_RE =
  /password|secret|token|apikey|api_key|authorization|cookie|hash|totp|credential/i;

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}...[truncated]` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : redactValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

function writeLog(
  level: LogLevel,
  event: string,
  meta?: Record<string, unknown>
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    requestId: (meta?.requestId as string) ?? randomUUID(),
    ...(meta ? (redactValue(meta) as Record<string, unknown>) : {}),
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function logInfo(event: string, meta?: Record<string, unknown>): void {
  writeLog("info", event, meta);
}

export function logWarn(event: string, meta?: Record<string, unknown>): void {
  writeLog("warn", event, meta);
}

export function logError(
  event: string,
  err?: unknown,
  meta?: Record<string, unknown>
): void {
  const errorInfo =
    err instanceof Error
      ? {
          name: err.name,
          message: err.message,
        }
      : err !== undefined
        ? { message: String(err) }
        : undefined;

  writeLog("error", event, {
    ...meta,
    ...(errorInfo ? { error: errorInfo } : {}),
  });
}
