import type { ChatMessage, LLMProviderId } from "@/providers/types";
import {
  browserOllamaChatOnce,
  shouldUseBrowserDirectOllama,
} from "./clientOllama";
import { browserWebLlmChatOnce } from "./browserWebLlm";
import { AGENT_SYSTEM_PROMPT } from "./context";
import {
  AGENT_TOOLS,
  executeAgentTool,
  formatToolStepTitle,
  parseInlineToolCalls,
  type AgentToolEnvironment,
} from "./tools";

export interface AgentStepEvent {
  id: string;
  iteration: number;
  title: string;
  detail?: string;
  status: "running" | "done" | "error" | "pending";
}

export interface RunAgentOptions {
  provider: LLMProviderId;
  model: string;
  userPrompt: string;
  projectContext: string;
  history?: ChatMessage[];
  maxIterations?: number;
  temperature?: number;
  ollamaUrl?: string;
  geminiApiKey?: string;
  signal?: AbortSignal;
  env: AgentToolEnvironment;
  onStep: (step: AgentStepEvent) => void;
}

export interface RunAgentResult {
  finalText: string;
  iterations: number;
  stagedPaths: string[];
  aborted: boolean;
}

/**
 * Runs a bounded autonomous tool-calling loop against the browser WebContainer
 * and virtual file map, emitting structured step traces and enforcing iteration caps.
 */
export async function runBrowserAgent(
  options: RunAgentOptions
): Promise<RunAgentResult> {
  const maxIterations = Math.min(Math.max(1, options.maxIterations ?? 8), 12);
  const stagedPaths = new Set<string>();

  const messages: ChatMessage[] = [
    { role: "system", content: AGENT_SYSTEM_PROMPT },
    ...(options.history ?? []).slice(-6),
    {
      role: "user",
      content: `${options.userPrompt}\n\n--- Current Workspace Context ---\n${options.projectContext}`,
    },
  ];

  let finalText = "";
  let iterationsUsed = 0;

  for (let i = 1; i <= maxIterations; i++) {
    if (options.signal?.aborted) {
      return {
        finalText: finalText || "Agent stopped by user.",
        iterations: iterationsUsed,
        stagedPaths: Array.from(stagedPaths),
        aborted: true,
      };
    }

    iterationsUsed = i;
    const thinkStepId = `iter-${i}-think`;
    options.onStep({
      id: thinkStepId,
      iteration: i,
      title: `Step ${i}/${maxIterations}: Planning next action`,
      status: "running",
    });

    const stepController = new AbortController();
    const timeoutId = setTimeout(() => stepController.abort(), 90_000);
    const onParentAbort = () => stepController.abort();
    options.signal?.addEventListener("abort", onParentAbort, { once: true });

    let assistantMsg: ChatMessage;
    try {
      if (options.provider === "webllm") {
        const payload = await browserWebLlmChatOnce({
          model: options.model,
          messages,
          tools: AGENT_TOOLS,
          stream: false,
          temperature: options.temperature ?? 0.2,
          signal: stepController.signal,
        });
        assistantMsg = payload.message;
      } else if (
        options.provider === "ollama" &&
        shouldUseBrowserDirectOllama(options.ollamaUrl)
      ) {
        const payload = await browserOllamaChatOnce({
          model: options.model,
          messages,
          tools: AGENT_TOOLS,
          stream: false,
          temperature: options.temperature ?? 0.2,
          ollamaUrl: options.ollamaUrl,
          signal: stepController.signal,
        });
        assistantMsg = payload.message;
      } else {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: stepController.signal,
          body: JSON.stringify({
            provider: options.provider,
            model: options.model,
            messages,
            tools: AGENT_TOOLS,
            stream: false,
            temperature: options.temperature ?? 0.2,
            ollamaUrl: options.ollamaUrl,
            geminiApiKey: options.geminiApiKey,
          }),
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errBody.error || `Provider returned ${res.status}`);
        }

        const payload = (await res.json()) as { message: ChatMessage };
        assistantMsg = payload.message;
      }
      options.onStep({
        id: thinkStepId,
        iteration: i,
        title: `Step ${i}/${maxIterations}: Planned ${
          assistantMsg.tool_calls?.length
            ? `${assistantMsg.tool_calls.length} tool call(s)`
            : "final response"
        }`,
        status: "done",
      });
    } catch (err) {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener("abort", onParentAbort);
      const aborted = Boolean(options.signal?.aborted);
      options.onStep({
        id: thinkStepId,
        iteration: i,
        title: aborted ? "Agent cancelled" : "Model step failed",
        detail: err instanceof Error ? err.message : String(err),
        status: "error",
      });
      if (aborted) {
        return {
          finalText: finalText || "Agent stopped by user.",
          iterations: iterationsUsed,
          stagedPaths: Array.from(stagedPaths),
          aborted: true,
        };
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener("abort", onParentAbort);
    }

    messages.push(assistantMsg);
    if (!assistantMsg.tool_calls?.length && assistantMsg.content) {
      const inlineCalls = parseInlineToolCalls(assistantMsg.content);
      if (inlineCalls.length > 0) {
        assistantMsg.tool_calls = inlineCalls;
      }
    }

    if (assistantMsg.content) {
      const cleaned = assistantMsg.content
        .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
        .trim();
      if (cleaned) finalText = cleaned;
    }

    if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
      break;
    }

    for (let t = 0; t < assistantMsg.tool_calls.length; t++) {
      const call = assistantMsg.tool_calls[t];
      const toolStepId = `iter-${i}-tool-${t}`;
      const title = formatToolStepTitle(
        call.function.name,
        call.function.arguments
      );

      options.onStep({
        id: toolStepId,
        iteration: i,
        title,
        status: "running",
      });

      const result = await executeAgentTool(
        call.function.name,
        call.function.arguments,
        options.env
      );

      if (result.stagedPath) {
        stagedPaths.add(result.stagedPath);
      }

      options.onStep({
        id: toolStepId,
        iteration: i,
        title,
        detail: result.output.slice(0, 220),
        status: result.stagedPath
          ? "pending"
          : result.ok
            ? "done"
            : "error",
      });

      messages.push({
        role: "tool",
        name: call.function.name,
        tool_call_id: call.id,
        content: result.output,
      });
    }
  }

  if (!finalText) {
    finalText =
      stagedPaths.size > 0
        ? `Agent completed in ${iterationsUsed} step(s) and staged ${stagedPaths.size} file change(s) for review.`
        : `Agent completed in ${iterationsUsed} step(s).`;
  }

  return {
    finalText,
    iterations: iterationsUsed,
    stagedPaths: Array.from(stagedPaths),
    aborted: false,
  };
}
