"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import type * as MonacoNS from "monaco-editor";
import { configureMonacoLoader } from "@/lib/monacoConfig";

configureMonacoLoader();
import {
  Check,
  FileDiff,
  Loader2,
  Save,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { buildFimContext } from "@/lib/context";
import {
  browserOllamaChatOnce,
  browserOllamaCompleteFim,
  shouldUseBrowserDirectOllama,
  warmBrowserOllamaModel,
} from "@/lib/clientOllama";
import {
  browserWebLlmChatOnce,
  browserWebLlmCompleteFim,
} from "@/lib/browserWebLlm";
import { detectLanguage } from "@/lib/fileTree";
import { completeLocalFim } from "@/lib/localFim";
import { parseCodeBlocks } from "@/lib/parseCode";
import {
  useEditor,
  useEditorDispatch,
  type PendingDiffItem,
} from "@/state/EditorContext";
import { useSettings } from "@/state/SettingsContext";
import { useTheme } from "@/state/ThemeContext";
import { DiffPanel } from "./DiffPanel";
import { HintTooltip } from "./HintTooltip";

const MonacoEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-background text-xs text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin text-[var(--accent-orange)]" />
        Loading Monaco Editor...
      </div>
    ),
  }
);

interface EditorProps {
  getFileContent: (path: string) => string;
  onEditorChange: (path: string, value: string) => void;
  onSaveFile: (path: string) => void;
  onAcceptDiff: (diffId: string) => void;
  onRejectDiff: (diffId: string) => void;
  onAcceptAllDiffs: () => void;
  onRejectAllDiffs: () => void;
  editorInstanceRef: React.MutableRefObject<MonacoNS.editor.IStandaloneCodeEditor | null>;
  monacoInstanceRef: React.MutableRefObject<typeof MonacoNS | null>;
}

export const Editor = React.memo(function Editor({
  getFileContent,
  onEditorChange,
  onSaveFile,
  onAcceptDiff,
  onRejectDiff,
  onAcceptAllDiffs,
  onRejectAllDiffs,
  editorInstanceRef,
  monacoInstanceRef,
}: EditorProps) {
  const { openTabs, activeFile, dirty, pendingDiffs, activeDiffId } = useEditor();
  const dispatch = useEditorDispatch();
  const { settings, updateSettings } = useSettings();
  const { theme } = useTheme();

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeFileRef = useRef(activeFile);
  activeFileRef.current = activeFile;

  const fimAbortRef = useRef<AbortController | null>(null);
  const fimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fimCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightFimRef = useRef<{
    file: string;
    provider: string;
    model: string;
    prefix: string;
    suffixKey: string;
    controller: AbortController;
    promise: Promise<string>;
  } | null>(null);
  const warmedOllamaRef = useRef<string>("");
  const lastSuggestionRef = useRef<{
    file: string;
    basePrefix: string;
    suggestion: string;
  } | null>(null);
  const selectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inlineProviderDisposableRef = useRef<MonacoNS.IDisposable | null>(null);

  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({
    line: 1,
    col: 1,
  });
  const [suggestStatus, setSuggestStatus] = useState<
    "idle" | "fetching" | "showing" | "error"
  >("idle");
  const [suggestError, setSuggestError] = useState<string | null>(null);

  const [cmdKOpen, setCmdKOpen] = useState(false);
  const [cmdKInstruction, setCmdKInstruction] = useState("");
  const [cmdKLoading, setCmdKLoading] = useState(false);
  const [cmdKError, setCmdKError] = useState<string | null>(null);
  const [cmdKRange, setCmdKRange] = useState<{
    startLine: number;
    endLine: number;
    selectedText: string;
  } | null>(null);

  const openCmdKOverlay = useCallback(() => {
    const ed = editorInstanceRef.current;
    const file = activeFileRef.current;
    if (!ed || !file) return;
    const model = ed.getModel();
    const sel = ed.getSelection();
    if (model && sel && !sel.isEmpty()) {
      setCmdKRange({
        startLine: sel.startLineNumber,
        endLine: sel.endLineNumber,
        selectedText: model.getValueInRange(sel),
      });
    } else if (model) {
      const line = ed.getPosition()?.lineNumber ?? 1;
      setCmdKRange({
        startLine: line,
        endLine: line,
        selectedText: model.getLineContent(line),
      });
    }
    setCmdKError(null);
    setCmdKInstruction("");
    setCmdKOpen(true);
  }, [editorInstanceRef]);

  useEffect(() => {
    lastSuggestionRef.current = null;
    if (
      settings.provider === "ollama" &&
      settings.autocompleteEnabled &&
      settings.model
    ) {
      const warmKey = `${settings.ollamaUrl}|${settings.model}`;
      if (warmedOllamaRef.current !== warmKey) {
        warmedOllamaRef.current = warmKey;
        void warmBrowserOllamaModel(settings.model, settings.ollamaUrl);
      }
    }
  }, [
    settings.autocompleteEnabled,
    settings.model,
    settings.ollamaUrl,
    settings.provider,
  ]);

  useEffect(() => {
    return () => {
      inlineProviderDisposableRef.current?.dispose();
      fimAbortRef.current?.abort();
      if (fimTimerRef.current) clearTimeout(fimTimerRef.current);
      if (selectionTimerRef.current) clearTimeout(selectionTimerRef.current);
    };
  }, []);

  const handleBeforeMount = useCallback((monaco: typeof MonacoNS) => {
    monaco.editor.defineTheme("aether-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#0A0A0A",
        "editor.lineHighlightBackground": "#121212",
        "editorGutter.background": "#0A0A0A",
        "editorLineNumber.foreground": "#525252",
        "editorLineNumber.activeForeground": "#FFFFFF",
        "editor.selectionBackground": "#FF6B0038",
        "editorCursor.foreground": "#FF6B00",
      },
    });
    monaco.editor.defineTheme("aether-light", {
      base: "vs",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#FFFFFF",
        "editor.lineHighlightBackground": "#F5F5F5",
        "editorGutter.background": "#FFFFFF",
        "editorLineNumber.foreground": "#A3A3A3",
        "editorLineNumber.activeForeground": "#0A0A0A",
        "editor.selectionBackground": "#FF6B002B",
        "editorCursor.foreground": "#EA580C",
      },
    });
  }, []);

  const handleMount = useCallback(
    (
      editor: MonacoNS.editor.IStandaloneCodeEditor,
      monaco: typeof MonacoNS
    ) => {
      editorInstanceRef.current = editor;
      monacoInstanceRef.current = monaco;

      // Ctrl/Cmd+S save binding
      editor.addAction({
        id: "aethercode.saveFile",
        label: "Save Current File",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
        run: () => {
          if (activeFileRef.current) {
            onSaveFile(activeFileRef.current);
          }
        },
      });

      // Ctrl/Cmd+K inline edit widget
      editor.addAction({
        id: "aethercode.inlineEdit",
        label: "AI Inline Edit",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK],
        run: () => {
          openCmdKOverlay();
        },
      });

      // Alt+\ triggers inline AI suggestion manually at cursor
      editor.addAction({
        id: "aethercode.triggerInlineSuggest",
        label: "Trigger AI Inline Suggestion",
        keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.Backslash],
        run: () => {
          editor.trigger("aethercode", "editor.action.inlineSuggest.trigger", {});
        },
      });

      editor.onDidChangeCursorPosition((e) => {
        setCursorPos({
          line: e.position.lineNumber,
          col: e.position.column,
        });
      });

      editor.onDidChangeCursorSelection(() => {
        if (selectionTimerRef.current) clearTimeout(selectionTimerRef.current);
        selectionTimerRef.current = setTimeout(() => {
          const file = activeFileRef.current;
          const model = editor.getModel();
          const sel = editor.getSelection();
          if (!file || !model || !sel || sel.isEmpty()) {
            dispatch({ type: "setSelection", selection: null });
            return;
          }
          dispatch({
            type: "setSelection",
            selection: {
              path: file,
              startLine: sel.startLineNumber,
              endLine: sel.endLineNumber,
              text: model.getValueInRange(sel),
            },
          });
        }, 150);
      });

      // Register ghost-text FIM inline completion provider once
      inlineProviderDisposableRef.current?.dispose();
      inlineProviderDisposableRef.current =
        monaco.languages.registerInlineCompletionsProvider("*", {
          provideInlineCompletions: async (
            model: MonacoNS.editor.ITextModel,
            position: MonacoNS.Position,
            _ctx: MonacoNS.languages.InlineCompletionContext,
            token: MonacoNS.CancellationToken
          ) => {
            const currentSettings = settingsRef.current;
            if (!currentSettings.autocompleteEnabled || !currentSettings.model) {
              return { items: [] };
            }

            const fullText = model.getValue();
            const isManualTrigger =
              _ctx.triggerKind ===
              monaco.languages.InlineCompletionTriggerKind.Explicit;
            if (!fullText.trim() && !isManualTrigger) {
              return { items: [] };
            }

            const { prefix, suffix } = buildFimContext(
              fullText,
              position.lineNumber,
              position.column,
              1200,
              300
            );

            const currentFile = activeFileRef.current ?? model.uri.path;
            const activeLang = model.getLanguageId() || detectLanguage(currentFile);
            const suffixKey = suffix.slice(0, 60);

            const toInlineResult = (text: string) => {
              if (fimCacheRef.current.size > 200) {
                const firstKey = fimCacheRef.current.keys().next().value;
                if (firstKey) fimCacheRef.current.delete(firstKey);
              }
              fimCacheRef.current.set(cacheKey, text);
              lastSuggestionRef.current = {
                file: currentFile,
                basePrefix: prefix,
                suggestion: text,
              };
              return {
                items: [
                  {
                    insertText: text,
                    range: new monaco.Range(
                      position.lineNumber,
                      position.column,
                      position.lineNumber,
                      position.column
                    ),
                  },
                ],
                enableForwardStability: true,
              };
            };

            // 0ms forward-continuation match while typing steadily
            const prevSug = lastSuggestionRef.current;
            if (
              prevSug &&
              prevSug.file === currentFile &&
              prefix.startsWith(prevSug.basePrefix) &&
              prefix.length > prevSug.basePrefix.length
            ) {
              const typedDelta = prefix.slice(prevSug.basePrefix.length);
              if (
                prevSug.suggestion.startsWith(typedDelta) &&
                prevSug.suggestion.length > typedDelta.length
              ) {
                return {
                  items: [
                    {
                      insertText: prevSug.suggestion.slice(typedDelta.length),
                      range: new monaco.Range(
                        position.lineNumber,
                        position.column,
                        position.lineNumber,
                        position.column
                      ),
                    },
                  ],
                  enableForwardStability: true,
                };
              }
            }

            const cacheKey = `${currentSettings.provider}:${currentSettings.model}:${activeLang}:${currentFile}:${prefix.slice(-240)}:${suffixKey}`;
            const cached = fimCacheRef.current.get(cacheKey);
            if (cached) {
              return toInlineResult(cached);
            }

            // Coalesce with active in-flight Ollama stream if user typed 1-6 forward chars
            const inFlight = inFlightFimRef.current;
            if (
              inFlight &&
              inFlight.file === currentFile &&
              inFlight.provider === currentSettings.provider &&
              inFlight.model === currentSettings.model &&
              inFlight.suffixKey === suffixKey &&
              prefix.startsWith(inFlight.prefix)
            ) {
              const typedDelta = prefix.slice(inFlight.prefix.length);
              if (
                typedDelta.length > 0 &&
                typedDelta.length <= 6 &&
                !typedDelta.includes("\n")
              ) {
                const coalesced = await new Promise<string>((resolve) => {
                  const cancelSub = token.onCancellationRequested(() =>
                    resolve("")
                  );
                  inFlight.promise
                    .then((res) => {
                      cancelSub.dispose();
                      resolve(res);
                    })
                    .catch(() => {
                      cancelSub.dispose();
                      resolve("");
                    });
                });
                if (token.isCancellationRequested) {
                  return { items: [] };
                }
                if (
                  coalesced.startsWith(typedDelta) &&
                  coalesced.length > typedDelta.length
                ) {
                  return toInlineResult(coalesced.slice(typedDelta.length));
                }
              }
            }

            if (fimTimerRef.current) clearTimeout(fimTimerRef.current);

            const completion = await new Promise<string>((resolve) => {
              const timer = setTimeout(async () => {
                if (token.isCancellationRequested) {
                  resolve("");
                  return;
                }

                // Abort previous non-coalesced request only when starting a fresh call
                fimAbortRef.current?.abort();
                const controller = new AbortController();
                fimAbortRef.current = controller;
                const timeoutMs =
                  currentSettings.provider === "ollama" ? 6500 : 4500;
                const reqTimeout = setTimeout(
                  () => controller.abort(),
                  timeoutMs
                );
                setSuggestStatus("fetching");
                setSuggestError(null);

                const localFallback = () =>
                  completeLocalFim({
                    prefix,
                    suffix,
                    language: activeLang,
                    filePath: currentFile,
                  });

                const requestPromise = (async (): Promise<string> => {
                  try {
                    let text = "";

                    if (currentSettings.provider === "webllm") {
                      text = await browserWebLlmCompleteFim({
                        model: currentSettings.model,
                        prefix,
                        suffix,
                        filePath: currentFile,
                        language: activeLang,
                        temperature: 0.1,
                        maxTokens: 64,
                      });
                    } else if (
                      currentSettings.provider === "ollama" &&
                      shouldUseBrowserDirectOllama(currentSettings.ollamaUrl)
                    ) {
                      text = await browserOllamaCompleteFim({
                        model: currentSettings.model,
                        prefix,
                        suffix,
                        filePath: currentFile,
                        language: activeLang,
                        temperature: 0.1,
                        maxTokens: 64,
                        ollamaUrl: currentSettings.ollamaUrl,
                        signal: controller.signal,
                      });
                    } else if (currentSettings.provider === "demo") {
                      text = localFallback();
                    } else {
                      const res = await fetch("/api/complete", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        signal: controller.signal,
                        body: JSON.stringify({
                          provider: currentSettings.provider,
                          model: currentSettings.model,
                          prefix,
                          suffix,
                          filePath: currentFile,
                          language: activeLang,
                          temperature: 0.1,
                          maxTokens: 64,
                          ollamaUrl: currentSettings.ollamaUrl,
                          geminiApiKey:
                            currentSettings.geminiApiKey || undefined,
                        }),
                      });
                      if (res.ok) {
                        const data = (await res.json()) as {
                          completion?: string;
                        };
                        text = data.completion ?? "";
                      }
                    }

                    clearTimeout(reqTimeout);
                    if (!text && !controller.signal.aborted) {
                      text = localFallback();
                    }
                    setSuggestStatus("idle");
                    return text;
                  } catch {
                    clearTimeout(reqTimeout);
                    if (!controller.signal.aborted) {
                      setSuggestStatus("idle");
                      return localFallback();
                    }
                    return "";
                  }
                })();

                inFlightFimRef.current = {
                  file: currentFile,
                  provider: currentSettings.provider,
                  model: currentSettings.model,
                  prefix,
                  suffixKey,
                  controller,
                  promise: requestPromise,
                };

                requestPromise
                  .finally(() => {
                    if (inFlightFimRef.current?.promise === requestPromise) {
                      inFlightFimRef.current = null;
                    }
                  })
                  .then((text) => {
                    resolve(token.isCancellationRequested ? "" : text);
                  });
              }, 75);

              fimTimerRef.current = timer;
              token.onCancellationRequested(() => {
                clearTimeout(timer);
                resolve("");
              });
            });

            if (!completion || token.isCancellationRequested) {
              return { items: [] };
            }

            return toInlineResult(completion);
          },
          handleItemDidShow: () => {
            setSuggestStatus("showing");
          },
          handleEndOfLifetime: () => {
            setSuggestStatus((prev) => (prev === "showing" ? "idle" : prev));
          },
          disposeInlineCompletions: () => {},
        });
    },
    [dispatch, editorInstanceRef, monacoInstanceRef, onSaveFile, openCmdKOverlay]
  );

  const submitCmdKEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || !cmdKInstruction.trim()) return;
    setCmdKLoading(true);
    setCmdKError(null);

    const currentContent = getFileContent(activeFile);
    const lines = currentContent.split("\n");
    const rangeInfo = cmdKRange
      ? `Focus especially on lines ${cmdKRange.startLine}-${cmdKRange.endLine}:\n\`\`\`\n${cmdKRange.selectedText}\n\`\`\``
      : "";

    const numberedPreview = lines
      .map((l, idx) => `${idx + 1}: ${l}`)
      .join("\n")
      .slice(0, 12_000);

    const cmdKMessages = [
      {
        role: "system" as const,
        content: `You are performing a surgical inline edit on "${activeFile}". Return ONLY the complete updated file inside a fenced code block tagged with \`\`\`${detectLanguage(activeFile)}:${activeFile}\n...\n\`\`\`. No prose.`,
      },
      {
        role: "user" as const,
        content: `Instruction: ${cmdKInstruction.trim()}\n\n${rangeInfo}\n\nFull file (${activeFile}):\n\`\`\`\n${numberedPreview}\n\`\`\``,
      },
    ];

    try {
      let rawContent = "";
      if (settings.provider === "webllm") {
        const webLlmData = await browserWebLlmChatOnce({
          model: settings.model,
          stream: false,
          temperature: 0.1,
          messages: cmdKMessages,
        });
        rawContent = webLlmData.message?.content ?? "";
      } else if (
        settings.provider === "ollama" &&
        shouldUseBrowserDirectOllama(settings.ollamaUrl)
      ) {
        const directData = await browserOllamaChatOnce({
          model: settings.model,
          stream: false,
          temperature: 0.1,
          ollamaUrl: settings.ollamaUrl,
          messages: cmdKMessages,
        });
        rawContent = directData.message?.content ?? "";
      } else {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: settings.provider,
            model: settings.model,
            stream: false,
            temperature: 0.1,
            ollamaUrl: settings.ollamaUrl,
            geminiApiKey: settings.geminiApiKey || undefined,
            messages: cmdKMessages,
          }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `Request failed (${res.status})`);
        }

        const data = (await res.json()) as {
          message?: { content?: string };
        };
        rawContent = data.message?.content ?? "";
      }
      const parsed = parseCodeBlocks(rawContent);

      let nextFileContent =
        parsed.edits.find((ed) => ed.path === activeFile)?.content ??
        parsed.edits[0]?.content;

      if (!nextFileContent) {
        // Fallback: strip fences if model emitted a single untagged fence
        const fenceMatch = rawContent.match(/```[^\n]*\n([\s\S]*?)```/);
        if (fenceMatch) {
          nextFileContent = fenceMatch[1].trimEnd();
        }
      }

      if (!nextFileContent) {
        throw new Error("Model did not return a valid code block.");
      }

      const diffItem: PendingDiffItem = {
        id: `cmdk-${Date.now()}`,
        path: activeFile,
        originalContent: currentContent,
        newContent: nextFileContent,
        source: "cmdk",
        summary: cmdKInstruction.trim(),
      };
      dispatch({ type: "stageDiffs", diffs: [diffItem] });
      setCmdKOpen(false);
    } catch (err) {
      setCmdKError(err instanceof Error ? err.message : "Inline edit failed");
    } finally {
      setCmdKLoading(false);
    }
  };

  if (activeDiffId && pendingDiffs.length > 0) {
    return (
      <DiffPanel
        onAcceptDiff={onAcceptDiff}
        onRejectDiff={onRejectDiff}
        onAcceptAll={onAcceptAllDiffs}
        onRejectAll={onRejectAllDiffs}
      />
    );
  }

  return (
    <div className="relative flex h-full flex-col bg-background">
      {/* Multi-file tab bar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-card pr-2">
        <div className="flex h-full items-center overflow-x-auto no-scrollbar">
          {openTabs.map((tabPath) => {
            const isActive = tabPath === activeFile;
            const isDirty = Boolean(dirty[tabPath]);
            const fileName = tabPath.split("/").pop() ?? tabPath;
            const tabLang = detectLanguage(tabPath).toUpperCase();
            return (
              <div
                key={tabPath}
                onClick={() => dispatch({ type: "open", path: tabPath })}
                className={`group relative flex h-full cursor-pointer items-center gap-2 border-r border-border px-3 text-xs transition-all duration-150 select-none ${
                  isActive
                    ? "bg-background text-foreground"
                    : "bg-card text-muted-foreground hover:bg-secondary/75 hover:text-foreground"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="editor-active-tab"
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="glow-active-indicator absolute inset-x-0 top-0 h-[2px]"
                  />
                )}
                <HintTooltip label={tabPath} shortcut={tabLang}>
                  <span className="flex items-center gap-1.5 font-mono text-[12px]">
                    <span
                      className={`size-1.5 rounded-full transition-colors ${
                        isActive
                          ? "bg-[var(--accent-orange)]"
                          : "bg-muted-foreground/40 group-hover:bg-[var(--accent-orange-ink)]"
                      }`}
                    />
                    {fileName}
                  </span>
                </HintTooltip>
                {isDirty && (
                  <HintTooltip label="Unsaved changes">
                    <span className="size-1.5 rounded-full bg-[#FF6B00]" />
                  </HintTooltip>
                )}
                <HintTooltip label={`Close ${fileName}`}>
                  <button
                    type="button"
                    aria-label={`Close ${fileName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      dispatch({ type: "close", path: tabPath });
                    }}
                    className="rounded p-0.5 text-muted-foreground opacity-65 transition-all duration-150 hover:bg-destructive/15 hover:text-destructive group-hover:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                </HintTooltip>
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pl-2">
          {pendingDiffs.length > 0 && (
            <HintTooltip label="Open AI Diff Reviewer">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: "selectDiff", id: pendingDiffs[0].id })
                }
                className="flex items-center gap-1 rounded-md border border-[var(--accent-orange)]/50 bg-[var(--accent-orange-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-orange-ink)] transition-all duration-150 hover:opacity-90"
              >
                <FileDiff className="size-3.5" />
                Review {pendingDiffs.length} Diff{pendingDiffs.length > 1 ? "s" : ""}
              </button>
            </HintTooltip>
          )}

          {activeFile && (
            <>
              <HintTooltip label="Inline AI Rewrite" shortcut="Ctrl/Cmd+K">
                <button
                  type="button"
                  onClick={openCmdKOverlay}
                  className="flex items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs text-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/75 hover:bg-secondary/90"
                >
                  <Wand2 className="size-3 text-[var(--accent-orange-ink)]" />
                  <span>Edit</span>
                  <kbd className="rounded bg-background px-1 font-mono text-[10px] text-muted-foreground">
                    ⌘K
                  </kbd>
                </button>
              </HintTooltip>

              <HintTooltip label="Save current file" shortcut="Ctrl/Cmd+S">
                <button
                  type="button"
                  onClick={() => onSaveFile(activeFile)}
                  className="flex items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs text-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/75 hover:bg-secondary/90"
                >
                  {dirty[activeFile] ? (
                    <Save className="size-3 text-[var(--accent-orange)]" />
                  ) : (
                    <Check className="size-3 text-foreground" />
                  )}
                  <span>{dirty[activeFile] ? "Save" : "Saved"}</span>
                </button>
              </HintTooltip>
            </>
          )}
        </div>
      </div>

      {/* Cmd+K Floating Inline Edit Widget */}
      <AnimatePresence>
        {cmdKOpen && activeFile && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="glow-hero-surface absolute top-12 left-1/2 z-30 w-[min(560px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-[var(--accent-orange)]/60 bg-card p-3"
          >
            <form onSubmit={submitCmdKEdit} className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-[var(--accent-orange-ink)]" />
                  <span className="font-medium text-foreground">
                    Inline Edit ({activeFile}
                    {cmdKRange
                      ? ` · L${cmdKRange.startLine}-${cmdKRange.endLine}`
                      : ""}
                    )
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCmdKOpen(false)}
                  className="rounded p-0.5 hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  autoFocus
                  value={cmdKInstruction}
                  onChange={(e) => setCmdKInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setCmdKOpen(false);
                  }}
                  placeholder="Describe the edit (e.g., Add loading state and error alert)..."
                  className="h-9 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={cmdKLoading || !cmdKInstruction.trim()}
                  className="glow-cta flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-[#050505] disabled:opacity-50"
                >
                  {cmdKLoading ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Generating
                    </>
                  ) : (
                    "Generate Diff"
                  )}
                </button>
              </div>

              {cmdKError && (
                <p className="text-xs text-destructive">{cmdKError}</p>
              )}
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Monaco Editor */}
      <div className="flex-1 min-h-0">
        {activeFile ? (
          <MonacoEditor
            height="100%"
            theme={theme === "dark" ? "aether-dark" : "aether-light"}
            path={activeFile}
            language={detectLanguage(activeFile)}
            defaultValue={getFileContent(activeFile)}
            beforeMount={handleBeforeMount}
            onMount={handleMount}
            onChange={(value) => {
              if (activeFile && value !== undefined) {
                onEditorChange(activeFile, value);
              }
            }}
            options={{
              fontSize: 13,
              lineHeight: 20,
              fontFamily:
                "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              wordWrap: "on",
              quickSuggestions: { other: true, comments: true, strings: true },
              suggestOnTriggerCharacters: true,
              suggest: {
                preview: true,
                previewMode: "subwordSmart",
              },
              inlineSuggest: {
                enabled: settings.autocompleteEnabled,
                mode: "subwordSmart",
                showToolbar: "onHover",
                syntaxHighlightingEnabled: true,
                minShowDelay: 0,
              },
              smoothScrolling: true,
              padding: { top: 10 },
            }}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-[var(--ink-muted)]">
            <p className="text-sm font-medium text-muted-foreground">
              No file selected
            </p>
            <p>Pick a file from the Explorer or press Ctrl+Shift+P.</p>
          </div>
        )}
      </div>

      {/* Editor Status Bar with Inline Suggestion Controls */}
      <div className="flex h-7 shrink-0 items-center justify-between border-t border-border bg-card px-3 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-3 font-mono">
          {activeFile ? (
            <>
              <span>
                Ln {cursorPos.line}, Col {cursorPos.col}
              </span>
              <span className="text-[var(--ink-muted)]">·</span>
              <span className="uppercase">{detectLanguage(activeFile)}</span>
            </>
          ) : (
            <span>Ready</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activeFile && settings.autocompleteEnabled && (
            <HintTooltip
              label="Trigger inline AI suggestion"
              shortcut="Alt+\"
              side="top"
            >
              <button
                type="button"
                onClick={() =>
                  editorInstanceRef.current?.trigger(
                    "aethercode",
                    "editor.action.inlineSuggest.trigger",
                    {}
                  )
                }
                className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                Suggest (Alt+\)
              </button>
            </HintTooltip>
          )}

          <HintTooltip
            label={
              suggestError
                ? `${suggestError} (click to toggle)`
                : "Toggle inline AI suggestions while typing"
            }
            shortcut={settings.autocompleteEnabled ? "On" : "Off"}
            side="top"
          >
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  autocompleteEnabled: !settings.autocompleteEnabled,
                })
              }
              className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                !settings.autocompleteEnabled
                  ? "text-[var(--ink-muted)] hover:bg-secondary hover:text-foreground"
                  : suggestStatus === "error"
                    ? "text-[var(--accent-orange-ink)] hover:bg-[var(--accent-orange-soft)]"
                    : suggestStatus === "showing"
                      ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                      : suggestStatus === "fetching"
                        ? "text-[var(--accent-orange-ink)]"
                        : "text-foreground/85 hover:bg-secondary"
              }`}
            >
            {suggestStatus === "fetching" ? (
              <Loader2 className="size-3 animate-spin text-[var(--accent-orange)]" />
            ) : (
              <Sparkles
                className={`size-3 ${
                  settings.autocompleteEnabled
                    ? "text-[var(--accent-orange)]"
                    : "text-[var(--ink-muted)]"
                }`}
              />
            )}
            <span>
              {!settings.autocompleteEnabled
                ? "Inline Suggest: Off"
                : suggestStatus === "showing"
                  ? "Tab to accept suggestion"
                  : suggestStatus === "fetching"
                    ? `Suggesting (${settings.provider})...`
                    : suggestStatus === "error"
                      ? `Suggest offline (${settings.provider})`
                      : `Inline Suggest: ${settings.provider} (${settings.model})`}
            </span>
          </button>
          </HintTooltip>
        </div>
      </div>
    </div>
  );
});
