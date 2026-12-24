import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { SsrfGuardError } from "@/lib/ssrfGuard";
import { getProvider } from "@/providers";

const completeSchema = z.object({
  provider: z.enum(["ollama", "gemini", "demo"]).default("ollama"),
  model: z.string().min(1).max(128),
  prefix: z.string().max(8_000),
  suffix: z.string().max(4_000).default(""),
  language: z.string().max(32).optional(),
  filePath: z.string().max(260).optional(),
  context: z.string().max(4_000).optional(),
  temperature: z.number().min(0).max(1).default(0.1),
  maxTokens: z.number().int().min(8).max(160).default(96),
  ollamaUrl: z.string().max(256).optional(),
  geminiApiKey: z.string().max(256).optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  const rl = checkRateLimit(
    req,
    { bucket: "complete", limit: 60, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const bodyResult = await readBoundedJson(req, 64 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = completeSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid completion request." },
        { status: 400 }
      );
    }

    const provider = getProvider(parsed.data.provider);
    let completion = "";
    try {
      const timeoutMs = parsed.data.provider === "ollama" ? 6500 : 4500;
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combinedSignal =
        typeof AbortSignal.any === "function"
          ? AbortSignal.any([req.signal, timeoutSignal])
          : req.signal;

      completion = await provider.completeFim({
        ...parsed.data,
        signal: combinedSignal,
      });
    } catch (providerErr) {
      if (req.signal.aborted) {
        return Response.json({ completion: "" }, { status: 499 });
      }
      if (providerErr instanceof SsrfGuardError) {
        return Response.json(
          { completion: "", error: providerErr.message },
          { status: 400 }
        );
      }
      // Graceful fallback to deterministic multi-language FIM on upstream timeout/unavailability
      completion = "";
    }

    if (!completion && parsed.data.provider !== "demo") {
      const fallbackProvider = getProvider("demo");
      completion = await fallbackProvider.completeFim(parsed.data);
    }

    return Response.json({ completion });
  } catch (err) {
    if (req.signal.aborted) {
      return Response.json({ completion: "" }, { status: 499 });
    }
    if (err instanceof SsrfGuardError) {
      return Response.json({ completion: "", error: err.message }, { status: 400 });
    }
    return safeApiError(err, "Completion unavailable.", 502);
  }
}
