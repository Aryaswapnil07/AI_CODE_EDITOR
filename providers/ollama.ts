import { formatFimFileHeader, streamOllamaFim } from "@/lib/ollamaFim";
import { validateOllamaBaseUrl } from "@/lib/ssrfGuard";
import { parseInlineToolCalls } from "@/lib/tools";
import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  LLMProvider,
  ModelInfo,
} from "./types";

export { formatFimFileHeader, parseInlineToolCalls };

async function resolveOllamaBaseUrl(override?: string): Promise<string> {
  return await validateOllamaBaseUrl(override);
}

function formatBytesToSize(bytes?: number): string | undefined {
  if (!bytes || !Number.isFinite(bytes)) return undefined;
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

function supportsToolCallingHeuristic(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("qwen") ||
    lower.includes("llama3.1") ||
    lower.includes("llama3.2") ||
    lower.includes("llama3.3") ||
    lower.includes("mistral") ||
    lower.includes("deepseek") ||
    lower.includes("command-r") ||
    lower.includes("granite")
  );
}

function supportsFimHeuristic(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("qwen2.5-coder") ||
    lower.includes("qwen") ||
    lower.includes("codellama") ||
    lower.includes("starcoder") ||
    lower.includes("deepseek-coder") ||
    lower.includes("codegemma")
  );
}

export class OllamaProvider implements LLMProvider {
  readonly id = "ollama" as const;

  async listModels(options?: {
    ollamaUrl?: string;
    signal?: AbortSignal;
  }): Promise<ModelInfo[]> {
    const baseUrl = await resolveOllamaBaseUrl(options?.ollamaUrl);
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: "GET",
      signal: options?.signal ?? AbortSignal.timeout(3000),
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`Ollama /api/tags failed with ${res.status}`);
    }

    const data = (await res.json()) as {
      models?: Array<{ name: string; size?: number }>;
    };

    return (data.models ?? []).map((m) => ({
      id: m.name,
      name: m.name,
      provider: "ollama" as const,
      size: formatBytesToSize(m.size),
      supportsTools: supportsToolCallingHeuristic(m.name),
      supportsFim: supportsFimHeuristic(m.name),
    }));
  }

  async streamChat(options: ChatRequestOptions): Promise<Response> {
    const baseUrl = await resolveOllamaBaseUrl(options.ollamaUrl);
    const upstream = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        tools: options.tools,
        stream: true,
        options:
          options.temperature !== undefined
            ? { temperature: options.temperature }
            : undefined,
      }),
      signal: options.signal,
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => upstream.statusText);
      throw new Error(`Ollama chat error (${upstream.status}): ${errText}`);
    }

    return new Response(upstream.body, {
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
    const baseUrl = await resolveOllamaBaseUrl(options.ollamaUrl);
    const upstream = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        tools: options.tools,
        stream: false,
        options:
          options.temperature !== undefined
            ? { temperature: options.temperature }
            : undefined,
      }),
      signal: options.signal,
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => upstream.statusText);
      // Automatic ReAct fallback if local model does not support Ollama native tools
      if (
        options.tools?.length &&
        upstream.status === 400 &&
        /does not support tools/i.test(errText)
      ) {
        return await this.chatOncePromptToolsFallback(baseUrl, options);
      }
      throw new Error(`Ollama chat error (${upstream.status}): ${errText}`);
    }

    const json = (await upstream.json()) as { message?: ChatMessage };
    const message = json.message ?? { role: "assistant", content: "" };
    if (!message.tool_calls?.length && message.content) {
      const parsedCalls = parseInlineToolCalls(message.content);
      if (parsedCalls.length > 0) {
        message.tool_calls = parsedCalls;
      }
    }
    return { message };
  }

  private async chatOncePromptToolsFallback(
    baseUrl: string,
    options: ChatRequestOptions
  ): Promise<{ message: ChatMessage }> {
    const toolGuide = (options.tools ?? [])
      .map(
        (t) =>
          `- ${t.function.name}(${Object.keys(t.function.parameters.properties).join(", ")}): ${t.function.description}`
      )
      .join("\n");

    const fallbackMessages = options.messages.map((m, idx) => {
      if (idx === 0 && m.role === "system") {
        return {
          ...m,
          content: `${m.content}\n\nTo invoke a tool, output ONLY:\n<tool_call>{"name":"tool_name","arguments":{...}}</tool_call>\nAvailable tools:\n${toolGuide}`,
        };
      }
      if (m.role === "tool") {
        return {
          role: "user" as const,
          content: `Tool "${m.name ?? "tool"}" output:\n${m.content}`,
        };
      }
      return { role: m.role, content: m.content };
    });

    const retry = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        messages: fallbackMessages,
        stream: false,
        options:
          options.temperature !== undefined
            ? { temperature: options.temperature }
            : undefined,
      }),
      signal: options.signal,
    });

    if (!retry.ok) {
      const errText = await retry.text().catch(() => retry.statusText);
      throw new Error(`Ollama fallback error (${retry.status}): ${errText}`);
    }

    const json = (await retry.json()) as { message?: ChatMessage };
    const message = json.message ?? { role: "assistant", content: "" };
    const parsedCalls = parseInlineToolCalls(message.content ?? "");
    if (parsedCalls.length > 0) {
      message.tool_calls = parsedCalls;
    }
    return { message };
  }

  async completeFim(options: FimRequestOptions): Promise<string> {
    const baseUrl = await resolveOllamaBaseUrl(options.ollamaUrl);
    return await streamOllamaFim({
      origin: baseUrl,
      model: options.model,
      prefix: options.prefix,
      suffix: options.suffix,
      language: options.language,
      filePath: options.filePath,
      context: options.context,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
      signal: options.signal,
    });
  }
}
