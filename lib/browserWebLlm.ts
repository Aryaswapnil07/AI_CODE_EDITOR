"use client";

import type { InitProgressReport, MLCEngine } from "@mlc-ai/web-llm";
import { sanitizeInlineCompletion } from "@/lib/context";
import { parseInlineToolCalls } from "@/lib/tools";
import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  ModelInfo,
  ToolDefinition,
} from "@/providers/types";

export const DEFAULT_WEBLLM_MODEL = "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC";

export const WEBLLM_MODELS: ModelInfo[] = [
  {
    id: "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 Coder 1.5B (WebGPU)",
    provider: "webllm",
    size: "1.6 GB",
    supportsTools: true,
    supportsFim: true,
  },
  {
    id: "Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 Coder 3B (WebGPU)",
    provider: "webllm",
    size: "2.5 GB",
    supportsTools: true,
    supportsFim: true,
  },
  {
    id: "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 Coder 0.5B Fast (WebGPU)",
    provider: "webllm",
    size: "0.9 GB",
    supportsTools: true,
    supportsFim: true,
  },
  {
    id: "Qwen2.5-Coder-7B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 Coder 7B (WebGPU)",
    provider: "webllm",
    size: "5.1 GB",
    supportsTools: true,
    supportsFim: true,
  },
];

export interface WebLlmLoadProgress {
  progress: number;
  text: string;
  modelId: string;
  ready: boolean;
}

let cachedEngine: MLCEngine | null = null;
let loadedModelId: string | null = null;
let loadPromise: Promise<MLCEngine> | null = null;
let loadingModelId: string | null = null;
const progressListeners = new Set<(state: WebLlmLoadProgress) => void>();

export function isWebGpuAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu)
  );
}

export function isWebLlmModelLoaded(modelId?: string): boolean {
  if (!cachedEngine || !loadedModelId) return false;
  return modelId ? loadedModelId === modelId : true;
}

export function subscribeWebLlmProgress(
  cb: (state: WebLlmLoadProgress) => void
): () => void {
  progressListeners.add(cb);
  return () => {
    progressListeners.delete(cb);
  };
}

function emitProgress(state: WebLlmLoadProgress) {
  for (const listener of progressListeners) {
    listener(state);
  }
}

export async function ensureWebLlmEngine(
  requestedModelId?: string
): Promise<MLCEngine> {
  if (!isWebGpuAvailable()) {
    throw new Error(
      "WebGPU is unavailable in this browser. Use Chrome or Edge 113+, or switch to Gemini / Ollama / Sandbox AI."
    );
  }

  const targetModel =
    WEBLLM_MODELS.find((m) => m.id === requestedModelId)?.id ??
    DEFAULT_WEBLLM_MODEL;

  if (cachedEngine && loadedModelId === targetModel) {
    return cachedEngine;
  }

  if (loadPromise && loadingModelId === targetModel) {
    return loadPromise;
  }

  loadingModelId = targetModel;
  emitProgress({
    progress: 0,
    text: `Preparing ${targetModel} in WebGPU cache...`,
    modelId: targetModel,
    ready: false,
  });

  loadPromise = (async () => {
    const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
    const engine = await CreateMLCEngine(targetModel, {
      initProgressCallback: (report: InitProgressReport) => {
        emitProgress({
          progress: report.progress ?? 0,
          text: report.text || `Loading ${targetModel}...`,
          modelId: targetModel,
          ready: false,
        });
      },
    });
    cachedEngine = engine;
    loadedModelId = targetModel;
    loadingModelId = null;
    loadPromise = null;
    emitProgress({
      progress: 1,
      text: `${targetModel} ready on WebGPU`,
      modelId: targetModel,
      ready: true,
    });
    return engine;
  })().catch((err) => {
    loadingModelId = null;
    loadPromise = null;
    emitProgress({
      progress: 0,
      text:
        err instanceof Error ? err.message : "Failed to initialize WebGPU model",
      modelId: targetModel,
      ready: false,
    });
    throw err;
  });

  return loadPromise;
}

function formatMessagesForWebLlm(
  messages: ChatMessage[],
  tools?: ToolDefinition[]
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const toolGuide = (tools ?? [])
    .map(
      (t) =>
        `- ${t.function.name}(${Object.keys(t.function.parameters.properties).join(", ")}): ${t.function.description}`
    )
    .join("\n");

  const formatted: Array<{
    role: "system" | "user" | "assistant";
    content: string;
  }> = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === "system") {
      const extra =
        tools?.length && i === 0
          ? `\n\nTo call a tool, respond ONLY with one or more blocks:\n<tool_call>{"name":"tool_name","arguments":{...}}</tool_call>\nAvailable tools:\n${toolGuide}`
          : "";
      formatted.push({ role: "system", content: `${m.content}${extra}` });
      continue;
    }
    if (m.role === "tool") {
      formatted.push({
        role: "user",
        content: `Tool "${m.name ?? "tool"}" output:\n${m.content}`,
      });
      continue;
    }
    if (m.role === "assistant") {
      const callSummary = m.tool_calls?.length
        ? m.tool_calls
            .map(
              (tc) =>
                `<tool_call>${JSON.stringify({ name: tc.function.name, arguments: tc.function.arguments })}</tool_call>`
            )
            .join("\n")
        : "";
      formatted.push({
        role: "assistant",
        content: [m.content, callSummary].filter(Boolean).join("\n") || "OK",
      });
      continue;
    }
    formatted.push({ role: "user", content: m.content });
  }

  return formatted;
}

export async function streamBrowserWebLlmChat(
  options: ChatRequestOptions
): Promise<Response> {
  const engine = await ensureWebLlmEngine(options.model);
  const formatted = formatMessagesForWebLlm(options.messages, options.tools);

  const chunks = await engine.chat.completions.create({
    messages: formatted,
    temperature: options.temperature ?? 0.2,
    stream: true,
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of chunks) {
          if (options.signal?.aborted) {
            await engine.interruptGenerate().catch(() => {});
            break;
          }
          const token = chunk.choices?.[0]?.delta?.content ?? "";
          if (token) {
            controller.enqueue(
              encoder.encode(
                JSON.stringify({
                  message: { role: "assistant", content: token },
                  done: false,
                }) + "\n"
              )
            );
          }
        }
        controller.enqueue(encoder.encode(JSON.stringify({ done: true }) + "\n"));
        controller.close();
      } catch (err) {
        controller.error(err);
      }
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

export async function browserWebLlmChatOnce(
  options: ChatRequestOptions
): Promise<{ message: ChatMessage }> {
  const engine = await ensureWebLlmEngine(options.model);
  const formatted = formatMessagesForWebLlm(options.messages, options.tools);

  if (options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const reply = await engine.chat.completions.create({
    messages: formatted,
    temperature: options.temperature ?? 0.2,
    stream: false,
  });

  const content = reply.choices?.[0]?.message?.content ?? "";
  const parsedCalls = options.tools?.length
    ? parseInlineToolCalls(content)
    : [];

  return {
    message: {
      role: "assistant",
      content,
      tool_calls: parsedCalls.length > 0 ? parsedCalls : undefined,
    },
  };
}

export async function browserWebLlmCompleteFim(
  options: FimRequestOptions
): Promise<string> {
  if (!isWebLlmModelLoaded(options.model)) {
    return "";
  }
  const engine = await ensureWebLlmEngine(options.model);
  const completion = await engine.chat.completions.create({
    temperature: options.temperature ?? 0.1,
    max_tokens: options.maxTokens ?? 72,
    stop: ["\n\n\n", "```"],
    stream: false,
    messages: [
      {
        role: "system",
        content: `You are an inline code autocomplete engine for ${options.language ?? "code"} (${options.filePath ?? "editor"}). Output ONLY the exact characters to insert at <CURSOR>. No markdown fences or prose.`,
      },
      {
        role: "user",
        content: `${options.prefix.slice(-1500)}<CURSOR>${options.suffix.slice(0, 500)}`,
      },
    ],
  });

  const raw = completion.choices?.[0]?.message?.content ?? "";
  return sanitizeInlineCompletion(raw, options.prefix, options.suffix);
}
