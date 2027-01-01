import { NextRequest } from "next/server";
import { z } from "zod";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { SsrfGuardError } from "@/lib/ssrfGuard";
import {
  demoProvider,
  geminiProvider,
  ollamaProvider,
  type ModelInfo,
} from "@/providers";

const modelsQuerySchema = z.object({
  ollamaUrl: z.string().trim().max(256).optional(),
  geminiApiKey: z.string().trim().min(10).max(256).optional(),
});

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(req, {
    bucket: "models",
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const rawOllamaUrl = req.nextUrl.searchParams.get("ollamaUrl")?.trim() || undefined;
  const rawGeminiKey = req.headers.get("x-gemini-api-key")?.trim() || undefined;
  const parsedParams = modelsQuerySchema.safeParse({
    ollamaUrl: rawOllamaUrl,
    geminiApiKey: rawGeminiKey,
  });
  if (!parsedParams.success) {
    return Response.json(
      { error: "Invalid model discovery parameters." },
      { status: 400 }
    );
  }
  const { ollamaUrl, geminiApiKey: headerGeminiKey } = parsedParams.data;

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
