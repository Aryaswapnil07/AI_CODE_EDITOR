"use client";

import { sanitizeInlineCompletion } from "@/lib/context";
import { parseInlineToolCalls } from "@/lib/tools";
import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  ModelInfo,
} from "@/providers/types";

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.endsWith(".localhost")
  );
}

/**
 * Returns the normalized loopback origin if `rawUrl` targets a local Ollama
 * daemon on the user's machine (localhost / 127.0.0.1 / ::1), or null otherwise.
 * Non-loopback URLs must always go through the server SSRF guard.
 */
export function resolveLocalLoopbackOrigin(rawUrl?: string): string | null {
  const candidate = rawUrl?.trim() || "http://localhost:11434";
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (!isLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Returns true when the app is served from a remote origin (such as Vercel)
 * and the selected Ollama URL is a local loopback address reachable only
 * directly from the user's browser.
 */
export function shouldUseBrowserDirectOllama(ollamaUrl?: string): boolean {
  if (typeof window === "undefined") return false;
  if (!resolveLocalLoopbackOrigin(ollamaUrl)) return false;
  return !isLoopbackHost(window.location.hostname);
}

function formatBytesToSize(bytes?: number): string | undefined {
  if (!bytes || !Number.isFinite(bytes)) return undefined;
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

function formatFimFileHeader(language?: string, filePath?: string): string {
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

function requireLocalOrigin(ollamaUrl?: string): string {
  const origin = resolveLocalLoopbackOrigin(ollamaUrl);
  if (!origin) {
    throw new Error(
      "Browser-direct Ollama is restricted to local loopback URLs (http://localhost:11434)."
    );
  }
  return origin;
}

function formatOllamaConnectionError(origin: string): Error {
  const pageOrigin =
    typeof window !== "undefined" ? window.location.origin : "this site";
  return new Error(
    `Cannot reach your local Ollama from the browser at ${origin}. Make sure Ollama is running with CORS allowed for ${pageOrigin} (e.g. PowerShell: $env:OLLAMA_ORIGINS="${pageOrigin}"; ollama serve), or switch to Gemini / Sandbox AI.`
  );
}

export async function probeBrowserOllama(
  ollamaUrl?: string,
  signal?: AbortSignal
): Promise<{ connected: boolean; models: ModelInfo[] }> {
  const origin = resolveLocalLoopbackOrigin(ollamaUrl);
  if (!origin) {
    return { connected: false, models: [] };
  }

  try {
    const res = await fetch(`${origin}/api/tags`, {
      method: "GET",
      signal: signal ?? AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return { connected: false, models: [] };
    }
    const data = (await res.json()) as {
      models?: Array<{ name: string; size?: number }>;
    };
    const models: ModelInfo[] = (data.models ?? []).map((m) => ({
      id: m.name,
      name: m.name,
      provider: "ollama",
      size: formatBytesToSize(m.size),
      supportsTools: true,
      supportsFim: true,
    }));
    return { connected: true, models };
  } catch {
    return { connected: false, models: [] };
  }
}

export async function streamBrowserOllamaChat(
  options: ChatRequestOptions
): Promise<Response> {
  const origin = requireLocalOrigin(options.ollamaUrl);
  let res: Response;
  try {
    res = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: options.signal,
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
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw formatOllamaConnectionError(origin);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Local Ollama error (${res.status}): ${errText}`);
  }
  return res;
}

export async function browserOllamaChatOnce(
  options: ChatRequestOptions
): Promise<{ message: ChatMessage }> {
  const origin = requireLocalOrigin(options.ollamaUrl);
  let res: Response;
  try {
    res = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: options.signal,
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
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw formatOllamaConnectionError(origin);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (
      options.tools?.length &&
      res.status === 400 &&
      /does not support tools/i.test(errText)
    ) {
      return await chatOnceReActFallback(origin, options);
    }
    throw new Error(`Local Ollama error (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { message?: ChatMessage };
  const message = json.message ?? { role: "assistant", content: "" };
  if (!message.tool_calls?.length && message.content) {
    const parsedCalls = parseInlineToolCalls(message.content);
    if (parsedCalls.length > 0) {
      message.tool_calls = parsedCalls;
    }
  }
  return { message };
}

async function chatOnceReActFallback(
  origin: string,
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

  const retry = await fetch(`${origin}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options.signal,
    body: JSON.stringify({
      model: options.model,
      messages: fallbackMessages,
      stream: false,
      options:
        options.temperature !== undefined
          ? { temperature: options.temperature }
          : undefined,
    }),
  });

  if (!retry.ok) {
    const errText = await retry.text().catch(() => retry.statusText);
    throw new Error(`Local Ollama fallback error (${retry.status}): ${errText}`);
  }

  const json = (await retry.json()) as { message?: ChatMessage };
  const message = json.message ?? { role: "assistant", content: "" };
  const parsedCalls = parseInlineToolCalls(message.content ?? "");
  if (parsedCalls.length > 0) {
    message.tool_calls = parsedCalls;
  }
  return { message };
}

export async function browserOllamaCompleteFim(
  options: FimRequestOptions
): Promise<string> {
  const origin = requireLocalOrigin(options.ollamaUrl);
  const contextHeader = formatFimFileHeader(options.language, options.filePath);
  const extraContext = options.context ? `${options.context}\n` : "";
  const promptWithContext = `${contextHeader}${extraContext}${options.prefix}`;

  try {
    const res = await fetch(`${origin}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: options.signal,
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

  return "";
}
