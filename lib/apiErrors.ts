import { logError } from "./logger";

/**
 * Returns a safe public error response without leaking database internals,
 * file paths, or stack traces in production.
 */
export function safeApiError(
  err: unknown,
  fallbackMessage: string,
  status = 500
): Response {
  logError("api_error", err, { status, fallbackMessage });
  const isProd = process.env.NODE_ENV === "production";
  const detail =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";

  if (!isProd && detail) {
    return Response.json({ error: detail }, { status });
  }

  return Response.json({ error: fallbackMessage }, { status });
}

/**
 * Reads JSON body safely while enforcing a maximum byte length to prevent
 * oversized payload abuse.
 */
export async function readBoundedJson(
  req: Request,
  maxBytes = 512 * 1024
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      response: Response.json(
        { error: "Request payload exceeds maximum allowed size." },
        { status: 413 }
      ),
    };
  }

  const rawText = await req.text();
  if (Buffer.byteLength(rawText, "utf-8") > maxBytes) {
    return {
      ok: false,
      response: Response.json(
        { error: "Request payload exceeds maximum allowed size." },
        { status: 413 }
      ),
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      response: Response.json({ error: "Malformed JSON body." }, { status: 400 }),
    };
  }
}
