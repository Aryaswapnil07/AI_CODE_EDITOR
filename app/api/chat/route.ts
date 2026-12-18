import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { SsrfGuardError } from "@/lib/ssrfGuard";
import { getProvider } from "@/providers";

const toolCallSchema = z.object({
  id: z.string().max(128).nullish().transform((v) => v ?? undefined),
  type: z.literal("function").optional(),
  function: z.object({
    name: z.string().min(1).max(64),
    arguments: z.union([z.record(z.string(), z.unknown()), z.string().max(64_000)]),
  }),
});

const chatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z
    .string()
    .max(48_000)
    .nullish()
    .transform((v) => v ?? ""),
  name: z.string().max(64).nullish().transform((v) => v ?? undefined),
  tool_calls: z.array(toolCallSchema).max(16).optional(),
  tool_call_id: z.string().max(128).nullish().transform((v) => v ?? undefined),
});

const toolDefSchema = z.object({
  type: z.literal("function"),
  function: z.object({
    name: z.string().min(1).max(64),
    description: z.string().max(512),
    parameters: z.object({
      type: z.literal("object"),
      properties: z.record(
        z.string(),
        z.object({
          type: z.string().max(32),
          description: z.string().max(256).optional(),
        })
      ),
      required: z.array(z.string().max(64)).max(16).optional(),
    }),
  }),
});

const chatBodySchema = z.object({
  provider: z.enum(["ollama", "gemini", "demo"]).default("ollama"),
  model: z.string().min(1).max(128),
  messages: z.array(chatMessageSchema).min(1).max(40),
  tools: z.array(toolDefSchema).max(16).optional(),
  stream: z.boolean().default(true),
  temperature: z.number().min(0).max(2).optional(),
  ollamaUrl: z.string().max(256).optional(),
  geminiApiKey: z.string().max(256).optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  const rl = checkRateLimit(
    req,
    { bucket: "chat", limit: 25, windowMs: 60_000 },
    user?.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const bodyResult = await readBoundedJson(req, 512 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = chatBodySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid chat request payload." },
        { status: 400 }
      );
    }

    const { provider: providerId, stream, ...rest } = parsed.data;
    const provider = getProvider(providerId);

    if (stream) {
      return await provider.streamChat({
        ...rest,
        stream: true,
        signal: req.signal,
      });
    }

    const result = await provider.chatOnce({
      ...rest,
      stream: false,
      signal: req.signal,
    });
    return Response.json(result);
  } catch (err) {
    if (req.signal.aborted) {
      return Response.json({ error: "Request aborted" }, { status: 499 });
    }
    if (err instanceof SsrfGuardError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    return safeApiError(err, "LLM provider request failed.", 502);
  }
}
