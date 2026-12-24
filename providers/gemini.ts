import { sanitizeInlineCompletion } from "@/lib/context";
import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  LLMProvider,
  ModelInfo,
  ToolCall,
  ToolDefinition,
} from "./types";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export const GEMINI_DEFAULT_MODELS: ModelInfo[] = [
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "gemini",
    supportsTools: true,
    supportsFim: true,
  },
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    provider: "gemini",
    supportsTools: true,
    supportsFim: true,
  },
  {
    id: "gemini-2.0-flash",
    name: "Gemini 2.0 Flash",
    provider: "gemini",
    supportsTools: true,
    supportsFim: true,
  },
];

function resolveGeminiKey(override?: string): string {
  const key = override?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
  if (!key) {
    throw new Error(
      "Missing Gemini API key. Add GEMINI_API_KEY to .env or enter one in Settings."
    );
  }
  return key;
}

function toGeminiContents(messages: ChatMessage[]) {
  const systemParts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content.trim()) systemParts.push(msg.content);
      continue;
    }

    if (msg.role === "user") {
      contents.push({
        role: "user",
        parts: [{ text: msg.content }],
      });
      continue;
    }

    if (msg.role === "assistant") {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) {
          const parsedArgs =
            typeof tc.function.arguments === "string"
              ? safeJsonParse(tc.function.arguments)
              : tc.function.arguments;
          parts.push({
            functionCall: {
              name: tc.function.name,
              args: parsedArgs,
            },
          });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: "model", parts });
      }
      continue;
    }

    if (msg.role === "tool") {
      const responsePart = {
        functionResponse: {
          name: msg.name ?? "tool_result",
          response: { result: msg.content },
        },
      };
      const prev = contents.at(-1);
      if (prev && prev.role === "user" && prev.parts.some((p) => "functionResponse" in p)) {
        prev.parts.push(responsePart);
      } else {
        contents.push({
          role: "user",
          parts: [responsePart],
        });
      }
    }
  }

  return {
    systemInstruction:
      systemParts.length > 0
        ? { parts: [{ text: systemParts.join("\n\n") }] }
        : undefined,
    contents,
  };
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function toGeminiTools(tools?: ToolDefinition[]) {
  if (!tools || tools.length === 0) return undefined;
  return [
    {
      functionDeclarations: tools.map((t) => {
        const hasProps =
          Object.keys(t.function.parameters.properties ?? {}).length > 0;
        return {
          name: t.function.name,
          description: t.function.description,
          ...(hasProps ? { parameters: t.function.parameters } : {}),
        };
      }),
    },
  ];
}

export class GeminiProvider implements LLMProvider {
  readonly id = "gemini" as const;

  async listModels(options?: {
    geminiApiKey?: string;
  }): Promise<ModelInfo[]> {
    const hasKey = Boolean(
      options?.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim()
    );
    return hasKey ? GEMINI_DEFAULT_MODELS : [];
  }

  async streamChat(options: ChatRequestOptions): Promise<Response> {
    const apiKey = resolveGeminiKey(options.geminiApiKey);
    const { systemInstruction, contents } = toGeminiContents(options.messages);
    const model = options.model || "gemini-2.5-flash";

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(
      model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const timeoutSignal = AbortSignal.timeout(45_000);
    const signal =
      options.signal && typeof AbortSignal.any === "function"
        ? AbortSignal.any([options.signal, timeoutSignal])
        : (options.signal ?? timeoutSignal);

    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction,
        contents,
        tools: toGeminiTools(options.tools),
        generationConfig: {
          temperature: options.temperature ?? 0.2,
        },
      }),
      signal,
    });

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => upstream.statusText);
      throw new Error(`Gemini stream error (${upstream.status}): ${errText}`);
    }

    // Transform Gemini SSE into Ollama-compatible NDJSON lines so client reader is unified
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let buffer = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const payload = trimmed.slice(5).trim();
              if (!payload || payload === "[DONE]") continue;

              try {
                const parsed = JSON.parse(payload) as {
                  candidates?: Array<{
                    content?: {
                      parts?: Array<{ text?: string }>;
                    };
                  }>;
                };
                const parts = parsed.candidates?.[0]?.content?.parts ?? [];
                const text = parts.map((p) => p.text ?? "").join("");
                if (text) {
                  controller.enqueue(
                    encoder.encode(
                      JSON.stringify({
                        message: { role: "assistant", content: text },
                        done: false,
                      }) + "\n"
                    )
                  );
                }
              } catch {
                // Ignore partial/malformed SSE chunk
              }
            }
          }
          controller.enqueue(
            encoder.encode(JSON.stringify({ done: true }) + "\n")
          );
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
      cancel() {
        reader.cancel().catch(() => {});
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  }

  async chatOnce(
    options: ChatRequestOptions
  ): Promise<{ message: ChatMessage }> {
    const apiKey = resolveGeminiKey(options.geminiApiKey);
    const { systemInstruction, contents } = toGeminiContents(options.messages);
    const model = options.model || "gemini-2.5-flash";

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction,
        contents,
        tools: toGeminiTools(options.tools),
        generationConfig: {
          temperature: options.temperature ?? 0.2,
        },
      }),
      signal: options.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const textParts: string[] = [];
    const toolCalls: ToolCall[] = [];

    for (const part of parts) {
      if (part.text) textParts.push(part.text);
      if (part.functionCall) {
        toolCalls.push({
          type: "function",
          function: {
            name: part.functionCall.name,
            arguments: part.functionCall.args ?? {},
          },
        });
      }
    }

    return {
      message: {
        role: "assistant",
        content: textParts.join(""),
        tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
      },
    };
  }

  async completeFim(options: FimRequestOptions): Promise<string> {
    const apiKey = resolveGeminiKey(options.geminiApiKey);
    const model = options.model || "gemini-2.5-flash";

    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const prompt = `Complete the ${options.language ?? "code"} strictly between <PRE> and <SUF>. Return ONLY the raw completion text that belongs at <MID>, with no markdown fences, no commentary, and no repetition of <PRE> or <SUF>.

<PRE>${options.prefix}<MID><SUF>${options.suffix}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.1,
          maxOutputTokens: options.maxTokens ?? 96,
        },
      }),
      signal: options.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini FIM error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const raw =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ??
      "";
    return sanitizeInlineCompletion(raw, options.prefix, options.suffix);
  }
}
