import { sanitizeInlineCompletion } from "@/lib/context";
import { validateOllamaBaseUrl } from "@/lib/ssrfGuard";
import { parseInlineToolCalls } from "@/lib/tools";
import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  LLMProvider,
  ModelInfo,
} from "./types";

export { parseInlineToolCalls };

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

export function formatFimFileHeader(
  language?: string,
  filePath?: string
): string {
  if (!filePath && !language) return "";
  const label = [filePath, language ? `(${language})` : ""]
    .filter(Boolean)
    .join(" ");
  const lang = (language ?? "").toLowerCase();

  if (
    lang === "python" ||
    lang === "shell" ||
    lang === "yaml" ||
    lang === "ini" ||
    lang === "dockerfile"
  ) {
    return `# File: ${label}\n`;
  }
  if (lang === "html" || lang === "xml" || lang === "markdown") {
    return `<!-- File: ${label} -->\n`;
  }
  if (lang === "css" || lang === "scss") {
    return `/* File: ${label} */\n`;
  }
  if (lang === "sql") {
    return `-- File: ${label}\n`;
  }
  return `// File: ${label}\n`;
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
    const contextHeader = formatFimFileHeader(
      options.language,
      options.filePath
    );
    const extraContext = options.context ? `${options.context}\n` : "";
    const promptWithContext = `${contextHeader}${extraContext}${options.prefix}`;

    try {
      const res = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: options.model,
          prompt: promptWithContext,
          suffix: options.suffix,
          stream: false,
          options: {
            temperature: options.temperature ?? 0.1,
            num_predict: options.maxTokens ?? 96,
            stop: ["\n\n\n", "```", "<|endoftext|>", "<|file_sep|>"],
          },
        }),
        signal: options.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as { response?: string };
        const cleaned = sanitizeInlineCompletion(
          data.response ?? "",
          options.prefix,
          options.suffix
        );
        if (cleaned) return cleaned;
      }
    } catch (err) {
      if (options.signal?.aborted) throw err;
    }

    // Fallback to /api/chat for Ollama models without native FIM suffix support
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        stream: false,
        options: {
          temperature: options.temperature ?? 0.1,
          num_predict: options.maxTokens ?? 80,
          stop: ["\n\n\n", "```"],
        },
        messages: [
          {
            role: "system",
            content: `You are an inline code autocomplete engine for ${options.language ?? "code"} (${options.filePath ?? "editor"}). Predict ONLY the exact code to insert at <CURSOR>. Never wrap in markdown fences or explain.`,
          },
          {
            role: "user",
            content: `${extraContext}${options.prefix}<CURSOR>${options.suffix}`,
          },
        ],
      }),
      signal: options.signal,
    });

    if (!chatRes.ok) {
      const errText = await chatRes.text().catch(() => chatRes.statusText);
      throw new Error(`Ollama completion error (${chatRes.status}): ${errText}`);
    }

    const chatData = (await chatRes.json()) as {
      message?: { content?: string };
    };
    return sanitizeInlineCompletion(
      chatData.message?.content ?? "",
      options.prefix,
      options.suffix
    );
  }
}
