"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock,
  FileDiff,
  Loader2,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import {
  Bubble,
  BubbleContent,
} from "@/components/ui/bubble";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@/components/ui/message";
import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { runBrowserAgent } from "@/lib/agent";
import {
  DEFAULT_WEBLLM_MODEL,
  isWebGpuAvailable,
  streamBrowserWebLlmChat,
  subscribeWebLlmProgress,
  WEBLLM_MODELS,
  type WebLlmLoadProgress,
} from "@/lib/browserWebLlm";
import {
  probeBrowserOllama,
  resolveLocalLoopbackOrigin,
  shouldUseBrowserDirectOllama,
  streamBrowserOllamaChat,
} from "@/lib/clientOllama";
import { buildProjectContext, CODE_EDIT_SYSTEM_PROMPT } from "@/lib/context";
import { readNdjsonStream } from "@/lib/ndjson";
import { parseCodeBlocks } from "@/lib/parseCode";
import type { AgentToolEnvironment } from "@/lib/tools";
import type { ChatMessage, ModelInfo } from "@/providers/types";
import { HintTooltip } from "./HintTooltip";
import {
  useChat,
  useChatDispatch,
  type PersistedChatMessage,
} from "@/state/ChatContext";
import { useEditor, useEditorDispatch } from "@/state/EditorContext";
import { useRun } from "@/state/RunContext";
import { useSettings } from "@/state/SettingsContext";

interface ChatPanelProps {
  projectId: string;
  getAllFiles: () => Array<{ path: string; content: string }>;
  getFileContent: (path: string) => string;
  agentEnv: AgentToolEnvironment;
  externalPromptRequest: { id: number; prompt: string } | null;
  pendingCommand: string | null;
  onResolvePendingCommand: (approved: boolean) => void;
}

function safeMarkdownUrl(url: string): string {
  const trimmed = url.trim();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#")
  ) {
    return trimmed;
  }
  return "";
}

export const ChatPanel = React.memo(function ChatPanel({
  projectId,
  getAllFiles,
  getFileContent,
  agentEnv,
  externalPromptRequest,
  pendingCommand,
  onResolvePendingCommand,
}: ChatPanelProps) {
  const { activeFile, selection } = useEditor();
  const editorDispatch = useEditorDispatch();
  const { chatId, messages, isStreaming, mode, agentSteps, error } = useChat();
  const chatDispatch = useChatDispatch();
  const { terminalErrors } = useRun();
  const { settings, updateSettings } = useSettings();

  // Streaming text stays isolated in local component state to avoid IDE re-renders
  const [streamingText, setStreamingText] = useState("");
  const [input, setInput] = useState("");
  const [includeActiveFile, setIncludeActiveFile] = useState(true);
  const [includeErrors, setIncludeErrors] = useState(true);

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [ollamaConnected, setOllamaConnected] = useState<boolean | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [webLlmProgress, setWebLlmProgress] = useState<WebLlmLoadProgress | null>(
    null
  );

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastHandledExternalId = useRef<number>(0);
  const didAutoFallbackRef = useRef<boolean>(false);

  useEffect(() => {
    return subscribeWebLlmProgress((progressState) => {
      setWebLlmProgress(progressState);
    });
  }, []);

  const fetchModels = useCallback(async () => {
    setLoadingModels(true);
    try {
      const headers: Record<string, string> = {};
      if (settings.geminiApiKey) {
        headers["x-gemini-api-key"] = settings.geminiApiKey;
      }
      const res = await fetch(
        `/api/models?ollamaUrl=${encodeURIComponent(settings.ollamaUrl)}`,
        { headers }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        models: ModelInfo[];
        ollamaConnected: boolean;
        geminiConfigured: boolean;
      };
      let allModels = data.models ?? [];
      let nextOllamaConnected = Boolean(data.ollamaConnected);

      if (!nextOllamaConnected && resolveLocalLoopbackOrigin(settings.ollamaUrl)) {
        const directProbe = await probeBrowserOllama(settings.ollamaUrl);
        if (directProbe.connected) {
          nextOllamaConnected = true;
          allModels = [
            ...directProbe.models,
            ...allModels.filter((m) => m.provider !== "ollama"),
          ];
        }
      }

      if (isWebGpuAvailable()) {
        allModels = [
          ...allModels.filter((m) => m.provider !== "webllm"),
          ...WEBLLM_MODELS,
        ];
      }

      setModels(allModels);
      setOllamaConnected(nextOllamaConnected);
      setGeminiConfigured(data.geminiConfigured);

      // On initial mount only, fall back from unreachable Ollama to Gemini, Browser WebGPU Qwen2.5-Coder, or Sandbox AI
      if (
        !didAutoFallbackRef.current &&
        settings.provider === "ollama" &&
        !nextOllamaConnected
      ) {
        didAutoFallbackRef.current = true;
        const geminiModel = allModels.find((m) => m.provider === "gemini");
        if (geminiModel) {
          updateSettings({ provider: "gemini", model: geminiModel.id });
          return;
        }
        if (isWebGpuAvailable()) {
          updateSettings({ provider: "webllm", model: DEFAULT_WEBLLM_MODEL });
          return;
        }
        const demoModel = allModels.find((m) => m.provider === "demo");
        if (demoModel) {
          updateSettings({ provider: "demo", model: demoModel.id });
          return;
        }
      }

      const providerModels = allModels.filter(
        (m) => m.provider === settings.provider
      );
      if (
        providerModels.length > 0 &&
        !providerModels.some((m) => m.id === settings.model)
      ) {
        const preferred =
          providerModels.find((m) => m.supportsFim) ?? providerModels[0];
        updateSettings({ model: preferred.id });
      }
    } catch {
      setOllamaConnected(false);
    } finally {
      setLoadingModels(false);
    }
  }, [settings.geminiApiKey, settings.model, settings.ollamaUrl, settings.provider, updateSettings]);

  useEffect(() => {
    fetchModels();
  }, [fetchModels]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, streamingText, agentSteps.length]);

  const persistMessages = useCallback(
    async (newMsgs: Array<{ role: "user" | "assistant" | "tool"; content: string }>) => {
      try {
        const res = await fetch(`/api/projects/${projectId}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chatId: chatId ?? undefined,
            messages: newMsgs,
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          chatId: string;
          messages: PersistedChatMessage[];
        };
        if (data.chatId && data.chatId !== chatId) {
          chatDispatch({ type: "setChatId", chatId: data.chatId });
        }
        return data.messages;
      } catch {
        return null;
      }
    },
    [chatDispatch, chatId, projectId]
  );

  const stageEditsFromResponse = useCallback(
    (markdown: string, source: "chat" | "agent") => {
      const parsed = parseCodeBlocks(markdown);
      if (parsed.edits.length === 0) return 0;

      const diffs = parsed.edits.map((edit, idx) => ({
        id: `${source}-${Date.now()}-${idx}`,
        path: edit.path,
        originalContent: getFileContent(edit.path),
        newContent: edit.content,
        source,
      }));
      editorDispatch({ type: "stageDiffs", diffs });
      return diffs.length;
    },
    [editorDispatch, getFileContent]
  );

  const handleApplySingleCodeBlock = useCallback(
    (code: string, fenceMeta?: string, explicitPath?: string) => {
      const parsed = parseCodeBlocks(`\`\`\`${fenceMeta ?? ""}\n${code}\n\`\`\``);
      const targetPath = explicitPath ?? parsed.edits[0]?.path ?? activeFile;
      if (!targetPath) return;

      editorDispatch({
        type: "stageDiffs",
        diffs: [
          {
            id: `block-${Date.now()}`,
            path: targetPath,
            originalContent: getFileContent(targetPath),
            newContent: parsed.edits[0]?.content ?? code,
            source: "chat",
          },
        ],
      });
    },
    [activeFile, editorDispatch, getFileContent]
  );

  const sendMessage = useCallback(
    async (promptText: string) => {
      const trimmed = promptText.trim();
      if (!trimmed || isStreaming) return;

      chatDispatch({ type: "setError", error: null });
      const userMsg: PersistedChatMessage = {
        id: `local-user-${Date.now()}`,
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      chatDispatch({ type: "appendMessage", message: userMsg });
      chatDispatch({ type: "setStreaming", streaming: true });
      setInput("");
      setStreamingText("");

      const allFiles = getAllFiles();
      const built = buildProjectContext({
        activeFile: includeActiveFile ? activeFile : null,
        activeContent:
          includeActiveFile && activeFile ? getFileContent(activeFile) : undefined,
        selection: includeActiveFile ? selection : null,
        files: allFiles,
        terminalErrors: includeErrors ? terminalErrors : [],
        maxChars: settings.provider === "gemini" ? 36_000 : 14_000,
      });

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        if (mode === "agent") {
          chatDispatch({ type: "clearSteps" });
          const historyForAgent: ChatMessage[] = messages
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content }));

          const result = await runBrowserAgent({
            provider: settings.provider,
            model: settings.model,
            userPrompt: trimmed,
            projectContext: built.promptContext,
            history: historyForAgent,
            maxIterations: settings.agentMaxIterations,
            temperature: settings.temperature,
            ollamaUrl: settings.ollamaUrl,
            geminiApiKey: settings.geminiApiKey || undefined,
            signal: controller.signal,
            env: agentEnv,
            onStep: (step) => {
              chatDispatch({ type: "upsertStep", step });
            },
          });

          const assistantMsg: PersistedChatMessage = {
            id: `local-assistant-${Date.now()}`,
            role: "assistant",
            content: result.finalText,
            createdAt: new Date().toISOString(),
          };
          chatDispatch({ type: "appendMessage", message: assistantMsg });
          await persistMessages([
            { role: "user", content: trimmed },
            { role: "assistant", content: result.finalText },
          ]);
        } else {
          const apiMessages: ChatMessage[] = [
            { role: "system", content: CODE_EDIT_SYSTEM_PROMPT },
            ...messages
              .filter((m) => m.role === "user" || m.role === "assistant")
              .slice(-8)
              .map((m) => ({ role: m.role, content: m.content })),
            {
              role: "user",
              content: `${trimmed}\n\n--- Workspace Context ---\n${built.promptContext}`,
            },
          ];

          const useDirectBrowserOllama =
            settings.provider === "ollama" &&
            shouldUseBrowserDirectOllama(settings.ollamaUrl);

          const res =
            settings.provider === "webllm"
              ? await streamBrowserWebLlmChat({
                  model: settings.model,
                  messages: apiMessages,
                  stream: true,
                  temperature: settings.temperature,
                  signal: controller.signal,
                })
              : useDirectBrowserOllama
                ? await streamBrowserOllamaChat({
                    model: settings.model,
                    messages: apiMessages,
                    stream: true,
                    temperature: settings.temperature,
                    ollamaUrl: settings.ollamaUrl,
                    signal: controller.signal,
                  })
                : await fetch("/api/chat", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    signal: controller.signal,
                    body: JSON.stringify({
                      provider: settings.provider,
                      model: settings.model,
                      messages: apiMessages,
                      stream: true,
                      temperature: settings.temperature,
                      ollamaUrl: settings.ollamaUrl,
                      geminiApiKey: settings.geminiApiKey || undefined,
                    }),
                  });

          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(errJson.error || `Chat failed (${res.status})`);
          }

          let finalOutput = "";
          await readNdjsonStream(res, {
            onToken(token) {
              finalOutput += token;
              setStreamingText(finalOutput);
            },
          });

          setStreamingText("");
          if (finalOutput.trim()) {
            const assistantMsg: PersistedChatMessage = {
              id: `local-assistant-${Date.now()}`,
              role: "assistant",
              content: finalOutput,
              createdAt: new Date().toISOString(),
            };
            chatDispatch({ type: "appendMessage", message: assistantMsg });
            await persistMessages([
              { role: "user", content: trimmed },
              { role: "assistant", content: finalOutput },
            ]);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          chatDispatch({
            type: "setError",
            error:
              err instanceof Error ? err.message : "Failed to reach AI model",
          });
        }
      } finally {
        abortRef.current = null;
        setStreamingText("");
        chatDispatch({ type: "setStreaming", streaming: false });
      }
    },
    [
      activeFile,
      agentEnv,
      chatDispatch,
      getAllFiles,
      getFileContent,
      includeActiveFile,
      includeErrors,
      isStreaming,
      messages,
      mode,
      persistMessages,
      selection,
      settings,
      terminalErrors,
    ]
  );

  useEffect(() => {
    if (
      externalPromptRequest &&
      externalPromptRequest.id !== lastHandledExternalId.current
    ) {
      lastHandledExternalId.current = externalPromptRequest.id;
      sendMessage(externalPromptRequest.prompt);
    }
  }, [externalPromptRequest, sendMessage]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleClearChat = async () => {
    if (isStreaming) handleStop();
    chatDispatch({ type: "setMessages", messages: [] });
    chatDispatch({ type: "clearSteps" });
    await fetch(`/api/projects/${projectId}/chat`, { method: "DELETE" }).catch(
      () => {}
    );
  };

  const providerModels = models.filter((m) => m.provider === settings.provider);

  return (
    <aside className="flex h-full flex-col bg-card text-foreground">
      {/* Header & Mode Tabs */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <div className="relative flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
          <HintTooltip label="Code-aware Q&A and diff blocks">
            <button
              type="button"
              onClick={() => chatDispatch({ type: "setMode", mode: "chat" })}
              className={`relative z-10 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === "chat"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {mode === "chat" && (
                <motion.span
                  layoutId="chat-mode-pill"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 -z-10 rounded-md bg-secondary shadow-[0_0_12px_-3px_rgba(255,107,0,0.45)]"
                />
              )}
              <Sparkles className="size-3 text-[var(--accent-orange-ink)]" />
              Chat
            </button>
          </HintTooltip>
          <HintTooltip label="Autonomous multi-step tool loop">
            <button
              type="button"
              onClick={() => chatDispatch({ type: "setMode", mode: "agent" })}
              className={`relative z-10 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === "agent"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {mode === "agent" && (
                <motion.span
                  layoutId="chat-mode-pill"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 -z-10 rounded-md bg-secondary shadow-[0_0_12px_-3px_rgba(255,107,0,0.45)]"
                />
              )}
              <Wrench className="size-3 text-[var(--accent-orange)]" />
              Agent
            </button>
          </HintTooltip>
        </div>

        <div className="flex items-center gap-1">
          <HintTooltip label="Refresh available models">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Refresh available models"
              onClick={fetchModels}
              className="transition-colors hover:bg-secondary hover:text-foreground"
            >
              <RefreshCw className={loadingModels ? "animate-spin" : ""} />
            </Button>
          </HintTooltip>
          <HintTooltip label="Clear chat history">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear chat history"
              onClick={handleClearChat}
              className="transition-colors hover:bg-destructive/15 hover:text-destructive"
            >
              <Trash2 />
            </Button>
          </HintTooltip>
        </div>
      </div>

      {/* Provider + Model Bar */}
      <div className="flex items-center gap-1.5 border-b border-border bg-background/60 px-2.5 py-1.5">
        <select
          aria-label="LLM Provider"
          value={settings.provider}
          onChange={(e) => {
            const nextProvider = e.target.value as
              | "ollama"
              | "webllm"
              | "gemini"
              | "demo";
            const nextModels = models.filter((m) => m.provider === nextProvider);
            updateSettings({
              provider: nextProvider,
              model:
                nextModels[0]?.id ??
                (nextProvider === "webllm"
                  ? DEFAULT_WEBLLM_MODEL
                  : nextProvider === "gemini"
                    ? "gemini-2.5-flash"
                    : nextProvider === "demo"
                      ? "sandbox-agent-v1"
                      : "qwen2.5-coder:3b"),
            });
          }}
          className="h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground outline-none focus:border-ring"
        >
          <option value="ollama">Ollama (Local)</option>
          <option value="webllm">Browser AI (WebGPU)</option>
          <option value="gemini">Gemini (Cloud)</option>
          <option value="demo">Sandbox AI (Demo)</option>
        </select>

        <select
          aria-label="Model"
          value={settings.model}
          onChange={(e) => updateSettings({ model: e.target.value })}
          className="h-8 min-w-0 flex-1 rounded-md border border-border bg-card px-2 font-mono text-xs text-foreground outline-none focus:border-ring"
        >
          {providerModels.length > 0 ? (
            providerModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.size ? ` (${m.size})` : ""}
              </option>
            ))
          ) : (
            <option value={settings.model}>{settings.model}</option>
          )}
        </select>
      </div>

      {/* WebGPU Model Download Progress */}
      {settings.provider === "webllm" &&
        webLlmProgress &&
        !webLlmProgress.ready && (
          <div className="border-b border-border bg-[var(--surface-void)] px-3 py-2 text-[11px] text-foreground">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">
                Loading in-browser WebGPU model...
              </span>
              <span className="shrink-0 font-mono text-[var(--accent-orange-ink)] tabular-nums">
                {Math.round(webLlmProgress.progress * 100)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full bg-[#FF6B00] transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.round(webLlmProgress.progress * 100))}%`,
                }}
              />
            </div>
            <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
              {webLlmProgress.text}
            </p>
          </div>
        )}

      {/* Ollama / Gemini Connectivity Banner */}
      {settings.provider === "ollama" && ollamaConnected === false && (
        <div className="border-b border-[var(--accent-orange)]/35 bg-[var(--accent-orange-soft)] px-3 py-2 text-[11px] text-foreground">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-[var(--accent-orange-ink)]" />
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">
                Local Ollama not detected at {settings.ollamaUrl}
              </p>
              <p className="text-muted-foreground">
                {shouldUseBrowserDirectOllama(settings.ollamaUrl)
                  ? "Download & run the 1-click launcher so your desktop Ollama connects to this site, or run Qwen2.5-Coder directly in your browser:"
                  : "Start local Ollama or switch to Browser WebGPU / Sandbox AI:"}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href="/scripts/start-ollama-windows.bat"
                  download="start-ollama-windows.bat"
                  className="rounded border border-border bg-card px-2 py-0.5 font-medium text-foreground hover:border-[var(--accent-orange)]/60"
                >
                  Windows Launcher (.bat)
                </a>
                <a
                  href="/scripts/start-ollama-mac-linux.sh"
                  download="start-ollama-mac-linux.sh"
                  className="rounded border border-border bg-card px-2 py-0.5 font-medium text-foreground hover:border-[var(--accent-orange)]/60"
                >
                  Mac/Linux (.sh)
                </a>
                <button
                  type="button"
                  onClick={fetchModels}
                  className="rounded border border-border bg-card px-2 py-0.5 font-medium text-foreground hover:border-[var(--accent-orange)]/60"
                >
                  Retry
                </button>
                {geminiConfigured && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        provider: "gemini",
                        model: "gemini-2.5-flash",
                      })
                    }
                    className="rounded border border-border bg-card px-2 py-0.5 font-medium text-foreground hover:border-[var(--accent-orange)]/60"
                  >
                    Use Gemini
                  </button>
                )}
                {isWebGpuAvailable() && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        provider: "webllm",
                        model: DEFAULT_WEBLLM_MODEL,
                      })
                    }
                    className="rounded border border-[var(--accent-orange)]/50 bg-[var(--accent-orange-soft)] px-2 py-0.5 font-medium text-[var(--accent-orange-ink)] hover:opacity-90"
                  >
                    Use Browser Qwen2.5 (WebGPU)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      provider: "demo",
                      model: "sandbox-agent-v1",
                    })
                  }
                  className="rounded border border-border bg-card px-2 py-0.5 font-medium text-muted-foreground hover:text-foreground"
                >
                  Sandbox AI
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Agent Trace Log */}
      {mode === "agent" && agentSteps.length > 0 && (
        <div className="max-h-48 overflow-y-auto border-b border-border bg-[var(--surface-void)] px-3 py-2">
          <Trace>
            {agentSteps.map((step) => (
              <TraceLine
                key={step.id}
                status={
                  step.status === "running"
                    ? "running"
                    : step.status === "error"
                      ? "error"
                      : step.status === "pending"
                        ? "pending"
                        : undefined
                }
              >
                <TraceIcon>
                  {step.status === "running" ? (
                    <Loader2 className="size-3.5 animate-spin text-[var(--accent-orange-ink)]" />
                  ) : step.status === "done" ? (
                    <CheckCircle2 className="size-3.5 text-foreground" />
                  ) : step.status === "pending" ? (
                    <Clock className="size-3.5 text-[var(--accent-orange)]" />
                  ) : (
                    <AlertCircle className="size-3.5 text-destructive" />
                  )}
                </TraceIcon>
                <TraceTitle className="text-xs">{step.title}</TraceTitle>
                {step.detail && (
                  <TraceDescription className="max-w-44 truncate text-[11px]">
                    {step.detail}
                  </TraceDescription>
                )}
              </TraceLine>
            ))}
          </Trace>
        </div>
      )}

      {/* Pending Agent Command Approval */}
      {pendingCommand && (
        <div className="border-b border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] px-3 py-2.5 text-xs">
          <p className="font-medium text-foreground">
            Approve sandbox command?
          </p>
          <code className="mt-1 block rounded border border-border bg-[var(--surface-void)] px-2 py-1 font-mono text-[11px] text-[var(--accent-orange-ink)]">
            {pendingCommand}
          </code>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onResolvePendingCommand(true)}
              className="rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
            >
              Allow Command
            </button>
            <button
              type="button"
              onClick={() => onResolvePendingCommand(false)}
              className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/20"
            >
              Deny
            </button>
          </div>
        </div>
      )}

      {/* Message List */}
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-3">
        {messages.length === 0 && !streamingText && (
          <div className="space-y-3 rounded-lg border border-border bg-background p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">
              {mode === "agent"
                ? "Agent Mode — Autonomous Sandbox Loop"
                : "Code-Aware Assistant"}
            </p>
            <p className="leading-relaxed">
              {mode === "agent"
                ? `Inspects files, runs safe npm commands, and stages file edits as diffs (cap: ${settings.agentMaxIterations} steps, approval mode ${settings.agentApprovalMode ? "ON" : "OFF"}).`
                : "Ask questions, request new features, or debug terminal errors. Tagged code blocks open directly in the Diff Reviewer."}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                "Add a dark-mode toggle button to the app",
                "Refactor into clean modular components",
                "Explain how the current file works",
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => sendMessage(sample)}
                  className="rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-[11px] text-foreground/85 transition-all duration-150 hover:translate-x-0.5 hover:border-[var(--accent-orange)]/75 hover:bg-[var(--accent-orange-soft)] hover:text-foreground"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const parsedEdits = !isUser ? parseCodeBlocks(msg.content).edits : [];

          return (
            <Message key={msg.id} align={isUser ? "end" : "start"}>
              <MessageContent>
                <MessageHeader className="justify-between px-0">
                  <span className="flex items-center gap-1.5">
                    {isUser ? (
                      <>
                        <User className="size-3 text-[var(--accent-orange-ink)]" />
                        <span>You</span>
                      </>
                    ) : (
                      <>
                        <Bot className="size-3 text-foreground" />
                        <span>Assistant</span>
                      </>
                    )}
                  </span>

                  {!isUser && parsedEdits.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => stageEditsFromResponse(msg.content, "chat")}
                      className="text-[var(--accent-orange-ink)]"
                    >
                      <FileDiff data-icon="inline-start" />
                      Apply {parsedEdits.length} file
                      {parsedEdits.length > 1 ? "s" : ""}
                    </Button>
                  )}
                </MessageHeader>

                <Bubble
                  variant={isUser ? "secondary" : "outline"}
                  align={isUser ? "end" : "start"}
                  className={isUser ? "max-w-[90%]" : "max-w-full w-full"}
                >
                  <BubbleContent className="w-full border-border text-xs">
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="prose dark:prose-invert prose-xs max-w-none break-words">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          urlTransform={safeMarkdownUrl}
                          components={{
                            code({ className, children, ...props }) {
                              const text = String(children).replace(/\n$/, "");
                              const isMultiline =
                                text.includes("\n") || Boolean(className);
                              if (!isMultiline) {
                                return (
                                  <code
                                    className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px] text-[var(--accent-orange-ink)]"
                                    {...props}
                                  >
                                    {children}
                                  </code>
                                );
                              }
                              const rawLang = (className ?? "").replace(
                                /^language-/,
                                ""
                              );
                              const matchedEdit = parsedEdits.find(
                                (ed) => ed.content.trim() === text.trim()
                              );
                              return (
                                <CodeBlock size="sm" className="my-2 bg-card">
                                  <CodeBlockHeader>
                                    <CodeBlockTitle className="font-mono text-[11px] text-muted-foreground">
                                      {matchedEdit?.path || rawLang || "code"}
                                    </CodeBlockTitle>
                                    <CodeBlockActions>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleApplySingleCodeBlock(
                                            text,
                                            rawLang,
                                            matchedEdit?.path
                                          )
                                        }
                                        className="rounded border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-orange-ink)] hover:border-ring"
                                      >
                                        Diff
                                      </button>
                                      <CodeBlockCopyButton value={text} />
                                    </CodeBlockActions>
                                  </CodeBlockHeader>
                                  <CodeBlockContent className="font-mono text-[11px]">
                                    <pre className="overflow-x-auto p-2.5">
                                      <code>{text}</code>
                                    </pre>
                                  </CodeBlockContent>
                                </CodeBlock>
                              );
                            },
                          }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}
                  </BubbleContent>
                </Bubble>
              </MessageContent>
            </Message>
          );
        })}

        {streamingText && (
          <Message align="start">
            <MessageContent>
              <MessageHeader className="px-0">
                <Loader2 className="mr-1.5 size-3 animate-spin text-[var(--accent-orange-ink)]" />
                <span>Streaming...</span>
              </MessageHeader>
              <Bubble variant="outline" align="start" className="w-full max-w-full">
                <BubbleContent className="w-full border-border text-xs">
                  <pre className="whitespace-pre-wrap font-sans">{streamingText}</pre>
                </BubbleContent>
              </Bubble>
            </MessageContent>
          </Message>
        )}

        {error && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}
      </div>

      {/* Context Chips & Prompt Composer */}
      <div className="shrink-0 border-t border-border bg-card p-2.5">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {activeFile && (
            <button
              type="button"
              onClick={() => setIncludeActiveFile((v) => !v)}
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] transition-colors ${
                includeActiveFile
                  ? "border border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border border-border bg-background text-muted-foreground"
              }`}
            >
              {activeFile}
              {selection ? ` (L${selection.startLine}-${selection.endLine})` : ""}
            </button>
          )}
          {terminalErrors.length > 0 && (
            <button
              type="button"
              onClick={() => setIncludeErrors((v) => !v)}
              className={`rounded-md px-2 py-0.5 text-[10px] transition-colors ${
                includeErrors
                  ? "border border-[var(--accent-orange)]/50 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border border-border bg-background text-muted-foreground"
              }`}
            >
              {terminalErrors.length} error{terminalErrors.length > 1 ? "s" : ""}
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="space-y-2"
        >
          <textarea
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage(input);
              }
            }}
            placeholder={
              mode === "agent"
                ? "Give the agent a multi-step feature to build..."
                : "Ask about this project or request code changes..."
            }
            className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground transition-all duration-150 focus:border-[var(--accent-orange)]/75 focus:shadow-[0_0_0_1px_rgba(255,107,0,0.2)] focus:outline-none"
          />

          <div className="flex items-center justify-between">
            <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
              {mode === "agent"
                ? `Approval: ${settings.agentApprovalMode ? "Diff + Cmd" : "Auto"}`
                : "Enter to send"}
            </Badge>

            {isStreaming ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleStop}
              >
                <Square data-icon="inline-start" />
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                size="sm"
                disabled={!input.trim()}
                className="glow-cta border-0 font-semibold text-[#050505]"
              >
                {mode === "agent" ? (
                  <>
                    <Play data-icon="inline-start" />
                    Run Agent
                  </>
                ) : (
                  <>
                    <Send data-icon="inline-start" />
                    Send
                  </>
                )}
              </Button>
            )}
          </div>
        </form>
      </div>
    </aside>
  );
});
