import { NextRequest } from "next/server";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { SsrfGuardError } from "@/lib/ssrfGuard";
import {
  demoProvider,
  geminiProvider,
  ollamaProvider,
  type ModelInfo,
} from "@/providers";

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(req, {
    bucket: "models",
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const ollamaUrl = req.nextUrl.searchParams.get("ollamaUrl") ?? undefined;
  const headerGeminiKey = req.headers.get("x-gemini-api-key") ?? undefined;

  let ollamaModels: ModelInfo[] = [];
  let ollamaConnected = false;
  let ollamaError: string | null = null;

  try {
    ollamaModels = await ollamaProvider.listModels({
      ollamaUrl,
      signal: req.signal,
    });
    ollamaConnected = true;
  } catch (err) {
    if (err instanceof SsrfGuardError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    ollamaError = "Unable to connect to local Ollama";
  }

  const geminiModels = await geminiProvider.listModels({
    geminiApiKey: headerGeminiKey,
  });
  const demoModels = await demoProvider.listModels();

  return Response.json({
    models: [...ollamaModels, ...geminiModels, ...demoModels],
    ollamaConnected,
    ollamaError,
    geminiConfigured: geminiModels.length > 0,
  });
}
