import { sanitizeInlineCompletion } from "./context";

export interface StreamOllamaFimOptions {
  origin: string;
  model: string;
  prefix: string;
  suffix: string;
  language?: string;
  filePath?: string;
  context?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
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

/**
 * Returns true when the cursor sits mid-line with typed code on the current
 * line (and not opening a new block), where single-line completions feel fastest.
 */
export function isMidLineCursor(prefix: string): boolean {
  const currentLine = (prefix.split("\n").pop() ?? "").trimEnd();
  if (!currentLine.trim()) return false;
  if (/(?:[:{[(,]|=>)$/.test(currentLine)) return false;
  return true;
}

export function shouldStopFimStream(raw: string, midLine: boolean): boolean {
  if (!raw) return false;

  // Wait if inside an unclosed reasoning block
  const openThink = raw.lastIndexOf("<think>");
  const closeThink = raw.lastIndexOf("</think>");
  if (openThink !== -1 && openThink > closeThink) {
    return false;
  }

  const content = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
  if (content.includes("```") || content.includes("\n\n\n")) {
    return true;
  }
  if (!content.trim()) return false;

  if (midLine) {
    // Stop as soon as the current line finishes after emitting content
    if (/\S[^\n]*\n/.test(content)) {
      return true;
    }
    return false;
  }

  // Block / new-line mode: cap at 4-5 lines or first blank line after content
  if (content.split("\n").length >= 5) {
    return true;
  }
  if (/\S[\s\S]*\n[ \t]*\n/.test(content)) {
    return true;
  }
  return false;
}

function linkAbortSignal(parent?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  if (!parent) {
    return { controller, cleanup: () => {} };
  }
  if (parent.aborted) {
    controller.abort(parent.reason);
    return { controller, cleanup: () => {} };
  }
  const onAbort = () => controller.abort(parent.reason);
  parent.addEventListener("abort", onAbort, { once: true });
  return {
    controller,
    cleanup: () => parent.removeEventListener("abort", onAbort),
  };
}

async function readNdjsonCompletion(
  res: Response,
  extractToken: (chunk: Record<string, unknown>) => string,
  midLine: boolean,
  earlyStopController: AbortController,
  parentSignal?: AbortSignal
): Promise<string> {
  if (!res.body || typeof res.body.getReader !== "function") {
    const text = await res.text();
    let acc = "";
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        acc += extractToken(parsed);
      } catch {
        // Ignore partial line
      }
    }
    return acc;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";

  try {
    while (true) {
      if (parentSignal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      let finished = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          accumulated += extractToken(parsed);
          if (parsed.done === true || shouldStopFimStream(accumulated, midLine)) {
            finished = true;
            break;
          }
        } catch {
          // Ignore malformed chunk
        }
      }

      if (finished) {
        earlyStopController.abort("fim-early-stop");
        await reader.cancel().catch(() => {});
        break;
      }
    }

    if (buffer.trim() && !parentSignal?.aborted) {
      try {
        const parsed = JSON.parse(buffer.trim()) as Record<string, unknown>;
        accumulated += extractToken(parsed);
      } catch {
        // Ignore trailing fragment
      }
    }
  } catch (err) {
    if (parentSignal?.aborted) throw err;
  } finally {
    reader.releaseLock();
  }

  return accumulated;
}

/**
 * Streams Ollama FIM completion with early line/block stop and keep_alive
 * so local inline ghost text appears at Copilot-like latency.
 */
export async function streamOllamaFim(
  options: StreamOllamaFimOptions
): Promise<string> {
  const midLine = isMidLineCursor(options.prefix);
  const contextHeader = formatFimFileHeader(options.language, options.filePath);
  const extraContext = options.context ? `${options.context}\n` : "";
  const promptWithContext = `${contextHeader}${extraContext}${options.prefix}`;
  const maxPredict = options.maxTokens ?? (midLine ? 36 : 64);

  // 1. Native FIM via /api/generate (streamed for immediate early exit)
  {
    const { controller, cleanup } = linkAbortSignal(options.signal);
    try {
      const res = await fetch(`${options.origin}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: options.model,
          prompt: promptWithContext,
          suffix: options.suffix,
          stream: true,
          keep_alive: "15m",
          options: {
            temperature: options.temperature ?? 0.1,
            num_predict: maxPredict,
            num_ctx: 2048,
            stop: ["\n\n\n", "```", "<|endoftext|>", "<|file_sep|>", "<EOT>"],
          },
        }),
      });

      if (res.ok) {
        const raw = await readNdjsonCompletion(
          res,
          (chunk) =>
            typeof chunk.response === "string" ? chunk.response : "",
          midLine,
          controller,
          options.signal
        );
        const cleaned = sanitizeInlineCompletion(
          raw,
          options.prefix,
          options.suffix
        );
        if (cleaned) return cleaned;
      }
    } catch (err) {
      if (options.signal?.aborted) throw err;
    } finally {
      cleanup();
    }
  }

  // 2. Chat-based <CURSOR> fallback for Ollama models without native FIM suffix support
  {
    const { controller, cleanup } = linkAbortSignal(options.signal);
    try {
      const res = await fetch(`${options.origin}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: options.model,
          stream: true,
          keep_alive: "15m",
          options: {
            temperature: options.temperature ?? 0.1,
            num_predict: maxPredict,
            num_ctx: 2048,
            stop: ["\n\n\n", "```"],
          },
          messages: [
            {
              role: "system",
              content: `You are an inline code autocomplete engine for ${options.language ?? "code"} (${options.filePath ?? "editor"}). Output ONLY the exact code to insert at <CURSOR>. No markdown fences, no commentary.`,
            },
            {
              role: "user",
              content: `${extraContext}${options.prefix}<CURSOR>${options.suffix}`,
            },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        throw new Error(`Ollama completion error (${res.status}): ${errText}`);
      }

      const raw = await readNdjsonCompletion(
        res,
        (chunk) => {
          const msg = chunk.message as { content?: unknown } | undefined;
          return typeof msg?.content === "string" ? msg.content : "";
        },
        midLine,
        controller,
        options.signal
      );
      return sanitizeInlineCompletion(raw, options.prefix, options.suffix);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      throw err;
    } finally {
      cleanup();
    }
  }
}

/**
 * Lightweight 1-token warmup ping so Ollama keeps the active coding model hot in memory.
 */
export async function pingOllamaWarmup(
  origin: string,
  model: string
): Promise<void> {
  try {
    await fetch(`${origin}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        model,
        prompt: "",
        stream: false,
        keep_alive: "15m",
        options: {
          num_predict: 1,
          num_ctx: 2048,
        },
      }),
    });
  } catch {
    // Non-fatal warmup
  }
}
