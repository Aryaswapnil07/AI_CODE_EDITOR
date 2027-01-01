"use client";

import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import Link from "next/link";
import type * as MonacoNS from "monaco-editor";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Command as CommandIcon,
  FolderTree,
  Globe,
  Loader2,
  Play,
  Settings2,
  Sparkles,
  Square,
  TerminalSquare,
  User,
} from "lucide-react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  getRecentTerminalOutput,
  isWebContainerSupported,
  mountAndRunProject,
  removeWebContainerPath,
  runWebContainerCommand,
  stopActiveProcess,
  writeWebContainerFile,
} from "@/lib/webcontainer";
import {
  runCWorkspace,
  runJavaWorkspace,
  runJsOrTsFallback,
  runPythonWorkspace,
} from "@/lib/browserRunners";
import { assertSafeProjectPath, normalizeProjectPath } from "@/lib/pathGuard";
import type { AgentToolEnvironment } from "@/lib/tools";
import {
  ChatProvider,
  useChatDispatch,
  type PersistedChatMessage,
} from "@/state/ChatContext";
import {
  EditorProvider,
  useEditor,
  useEditorDispatch,
} from "@/state/EditorContext";
import { RunProvider, useRun, useRunDispatch } from "@/state/RunContext";
import { useSettings } from "@/state/SettingsContext";
import { ChatPanel } from "./ChatPanel";
import { CommandPalette } from "./CommandPalette";
import { Editor } from "./Editor";
import { FileTree } from "./FileTree";
import { Preview } from "./Preview";
import { SettingsDialog } from "./SettingsDialog";
import { Terminal, type TerminalHandle } from "./Terminal";
import { TemplateLogo } from "./TemplateLogo";
import { ThemeToggle } from "./ThemeToggle";
import { HintTooltip } from "./HintTooltip";

interface InitialProjectData {
  id: string;
  name: string;
  template: string;
  files: Array<{ path: string; content: string }>;
  chatId: string | null;
  messages: PersistedChatMessage[];
}

class IDEErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("IDE ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground">
          <AlertTriangle className="size-8 text-[var(--accent-orange)]" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold">
              Workspace encountered an unexpected error
            </h2>
            <p className="max-w-md text-xs text-muted-foreground">
              {this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            Recover Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function IDEWorkspaceInner({ project }: { project: InitialProjectData }) {
  const { activeFile, panels, pendingDiffs, dirty } = useEditor();
  const editorDispatch = useEditorDispatch();
  const chatDispatch = useChatDispatch();
  const { status, crossOriginIsolated, terminalErrors } = useRun();
  const runDispatch = useRunDispatch();
  const { settings } = useSettings();

  // Keep live file text and saved baseline outside React state
  const filesMapRef = useRef<Map<string, string>>(
    new Map(project.files.map((f) => [normalizeProjectPath(f.path), f.content]))
  );
  const savedMapRef = useRef<Map<string, string>>(
    new Map(project.files.map((f) => [normalizeProjectPath(f.path), f.content]))
  );
  const dirtyQueueRef = useRef<Set<string>>(new Set());
  const dbSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wcWriteTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const saveInFlightRef = useRef<Promise<void>>(Promise.resolve());
  const runAbortRef = useRef<AbortController | null>(null);

  const editorInstanceRef = useRef<MonacoNS.editor.IStandaloneCodeEditor | null>(
    null
  );
  const monacoInstanceRef = useRef<typeof MonacoNS | null>(null);
  const terminalRef = useRef<TerminalHandle | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [externalPromptRequest, setExternalPromptRequest] = useState<{
    id: number;
    prompt: string;
  } | null>(null);
  const [savingStatus, setSavingStatus] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const [previewRevision, setPreviewRevision] = useState(0);
  const [pendingCommand, setPendingCommand] = useState<{
    command: string;
    resolve: (approved: boolean) => void;
  } | null>(null);

  // Check WebContainer browser support once on client mount; reload once if COOP/COEP headers were bypassed by soft navigation
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.isSecureContext &&
      !window.crossOriginIsolated
    ) {
      const guardKey = `aethercode.coop_reload.${project.id}`;
      try {
        if (!window.sessionStorage.getItem(guardKey)) {
          window.sessionStorage.setItem(guardKey, "1");
          window.location.replace(window.location.href);
          return;
        }
      } catch {
        // Ignore sessionStorage restrictions
      }
    }

    const check = isWebContainerSupported();
    runDispatch({ type: "setCrossOriginIsolated", isolated: check.supported });
    if (!check.supported) {
      runDispatch({
        type: "setStatus",
        status: "unsupported",
        errorMessage: check.reason ?? "WebContainer unsupported",
      });
    }
  }, [project.id, runDispatch]);

  const getFileContent = useCallback((path: string): string => {
    return filesMapRef.current.get(normalizeProjectPath(path)) ?? "";
  }, []);

  const getAllFiles = useCallback((): Array<{ path: string; content: string }> => {
    return Array.from(filesMapRef.current.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, content]) => ({ path, content }));
  }, []);

  const flushDbSave = useCallback(
    async (explicitPaths?: string[]) => {
      const targets = explicitPaths
        ? explicitPaths.map(normalizeProjectPath)
        : Array.from(dirtyQueueRef.current);

      if (targets.length === 0) return;

      const payloadFiles = targets
        .filter((p) => filesMapRef.current.has(p))
        .map((p) => ({
          path: p,
          content: filesMapRef.current.get(p)!,
        }));

      if (payloadFiles.length === 0) return;
      for (const p of targets) dirtyQueueRef.current.delete(p);

      // Serialize DB snapshots to prevent out-of-order writes
      const runSave = saveInFlightRef.current.then(async () => {
        setSavingStatus("saving");
        try {
          const res = await fetch(`/api/projects/${project.id}/files`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ files: payloadFiles }),
          });
          if (res.ok) {
            for (const f of payloadFiles) {
              if (filesMapRef.current.get(f.path) === f.content) {
                savedMapRef.current.set(f.path, f.content);
                editorDispatch({ type: "markDirty", path: f.path, dirty: false });
              }
            }
            setSavingStatus("saved");
          }
        } catch {
          // Re-queue on transient error
          for (const f of payloadFiles) dirtyQueueRef.current.add(f.path);
          setSavingStatus("idle");
        }
      });

      saveInFlightRef.current = runSave;
      await runSave;
    },
    [editorDispatch, project.id]
  );

  const scheduleDbAutosave = useCallback(
    (path: string) => {
      dirtyQueueRef.current.add(normalizeProjectPath(path));
      if (dbSaveTimerRef.current) clearTimeout(dbSaveTimerRef.current);
      dbSaveTimerRef.current = setTimeout(() => {
        flushDbSave();
      }, 1800);
    },
    [flushDbSave]
  );

  // Flush dirty snapshots with keepalive when user hides/leaves tab
  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState !== "hidden") return;
      const targets = Array.from(dirtyQueueRef.current);
      if (targets.length === 0) return;
      const payloadFiles = targets
        .filter((p) => filesMapRef.current.has(p))
        .map((p) => ({ path: p, content: filesMapRef.current.get(p)! }));
      if (payloadFiles.length === 0) return;
      dirtyQueueRef.current.clear();
      fetch(`/api/projects/${project.id}/files`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: payloadFiles }),
        keepalive: true,
      }).catch(() => {});
    };
    document.addEventListener("visibilitychange", flushOnHide);
    return () => document.removeEventListener("visibilitychange", flushOnHide);
  }, [project.id]);

  const syncMonacoModel = useCallback((path: string, content: string) => {
    const monaco = monacoInstanceRef.current;
    if (!monaco) return;
    const clean = normalizeProjectPath(path);
    const model = monaco.editor
      .getModels()
      .find(
        (m: MonacoNS.editor.ITextModel) =>
          normalizeProjectPath(m.uri.path) === clean
      );
    if (model && model.getValue() !== content) {
      model.pushEditOperations(
        [],
        [
          {
            range: model.getFullModelRange(),
            text: content,
          },
        ],
        () => null
      );
    }
  }, []);

  const handleEditorChange = useCallback(
    (path: string, value: string) => {
      const clean = normalizeProjectPath(path);
      filesMapRef.current.set(clean, value);

      const isDirtyNow = savedMapRef.current.get(clean) !== value;
      editorDispatch({ type: "markDirty", path: clean, dirty: isDirtyNow });
      setPreviewRevision((n) => n + 1);

      // Debounced write to WebContainer for HMR
      const existingTimer = wcWriteTimersRef.current.get(clean);
      if (existingTimer) clearTimeout(existingTimer);
      wcWriteTimersRef.current.set(
        clean,
        setTimeout(() => {
          wcWriteTimersRef.current.delete(clean);
          if (crossOriginIsolated) {
            writeWebContainerFile(clean, value).catch(() => {});
          }
        }, 350)
      );

      scheduleDbAutosave(clean);
    },
    [crossOriginIsolated, editorDispatch, scheduleDbAutosave]
  );

  const handleSaveFile = useCallback(
    (path: string) => {
      const clean = normalizeProjectPath(path);
      if (dbSaveTimerRef.current) clearTimeout(dbSaveTimerRef.current);
      flushDbSave([clean]);
    },
    [flushDbSave]
  );

  const applyContentProgrammatically = useCallback(
    async (path: string, content: string) => {
      const clean = assertSafeProjectPath(path);
      filesMapRef.current.set(clean, content);
      editorDispatch({ type: "addFile", path: clean, open: true });
      syncMonacoModel(clean, content);
      setPreviewRevision((n) => n + 1);
      if (crossOriginIsolated) {
        await writeWebContainerFile(clean, content).catch(() => {});
      }
      await flushDbSave([clean]);
    },
    [crossOriginIsolated, editorDispatch, flushDbSave, syncMonacoModel]
  );

  const handleAcceptDiff = useCallback(
    async (diffId: string) => {
      const item = pendingDiffs.find((d) => d.id === diffId);
      if (!item) return;
      await applyContentProgrammatically(item.path, item.newContent);
      editorDispatch({ type: "resolveDiff", id: diffId });
    },
    [applyContentProgrammatically, editorDispatch, pendingDiffs]
  );

  const handleRejectDiff = useCallback(
    (diffId: string) => {
      editorDispatch({ type: "resolveDiff", id: diffId });
    },
    [editorDispatch]
  );

  const handleAcceptAllDiffs = useCallback(async () => {
    for (const item of pendingDiffs) {
      await applyContentProgrammatically(item.path, item.newContent);
    }
    editorDispatch({ type: "clearDiffs" });
  }, [applyContentProgrammatically, editorDispatch, pendingDiffs]);

  const handleRejectAllDiffs = useCallback(() => {
    editorDispatch({ type: "clearDiffs" });
  }, [editorDispatch]);

  const handleCreateFile = useCallback(
    async (rawPath: string) => {
      try {
        const clean = assertSafeProjectPath(rawPath);
        if (filesMapRef.current.has(clean)) {
          editorDispatch({ type: "open", path: clean });
          return;
        }
        await applyContentProgrammatically(clean, "");
      } catch {
        // Invalid path ignored
      }
    },
    [applyContentProgrammatically, editorDispatch]
  );

  const handleCreateFolder = useCallback(
    (rawPath: string) => {
      try {
        const clean = assertSafeProjectPath(rawPath);
        editorDispatch({ type: "addFolder", path: clean });
      } catch {
        // Invalid path ignored
      }
    },
    [editorDispatch]
  );

  const handleRenamePath = useCallback(
    async (oldRaw: string, newRaw: string, isFolder: boolean) => {
      try {
        const oldPath = assertSafeProjectPath(oldRaw);
        const newPath = assertSafeProjectPath(newRaw);
        if (oldPath === newPath) return;

        const nextEntries: Array<[string, string]> = [];
        for (const [k, v] of filesMapRef.current.entries()) {
          const matches = isFolder
            ? k === oldPath || k.startsWith(`${oldPath}/`)
            : k === oldPath;
          if (matches) {
            const target = isFolder
              ? `${newPath}${k.slice(oldPath.length)}`
              : newPath;
            nextEntries.push([target, v]);
            filesMapRef.current.delete(k);
            savedMapRef.current.delete(k);
          }
        }
        for (const [k, v] of nextEntries) {
          filesMapRef.current.set(k, v);
          savedMapRef.current.set(k, v);
          if (crossOriginIsolated) {
            await writeWebContainerFile(k, v).catch(() => {});
          }
        }
        if (crossOriginIsolated) {
          await removeWebContainerPath(oldPath).catch(() => {});
        }
        editorDispatch({ type: "renamePath", oldPath, newPath, isFolder });
        await fetch(`/api/projects/${project.id}/files`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ oldPath, newPath, isFolder }),
        });
      } catch {
        // Ignore invalid rename
      }
    },
    [crossOriginIsolated, editorDispatch, project.id]
  );

  const handleDeletePath = useCallback(
    async (rawPath: string, isFolder: boolean) => {
      const clean = normalizeProjectPath(rawPath);
      for (const k of Array.from(filesMapRef.current.keys())) {
        const matches = isFolder
          ? k === clean || k.startsWith(`${clean}/`)
          : k === clean;
        if (matches) {
          filesMapRef.current.delete(k);
          savedMapRef.current.delete(k);
        }
      }
      if (crossOriginIsolated) {
        await removeWebContainerPath(clean).catch(() => {});
      }
      editorDispatch({ type: "deletePath", path: clean, isFolder });
      setPreviewRevision((n) => n + 1);
      await fetch(`/api/projects/${project.id}/files`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: clean, isFolder }),
      });
    },
    [crossOriginIsolated, editorDispatch, project.id]
  );

  const handleRunProject = useCallback(async () => {
    const allFiles = getAllFiles();
    const support = isWebContainerSupported();
    if (!support.supported) {
      const hasPkg = allFiles.some((f) => f.path === "package.json");
      const entry =
        activeFile ||
        allFiles.find((f) => /\.(py|java|c|ts|js|mjs)$/.test(f.path))?.path ||
        "";
      if (!hasPkg && entry) {
        const sink = {
          write: (chunk: string) => terminalRef.current?.write(chunk),
          onErrorLine: (line: string) =>
            runDispatch({ type: "pushTerminalError", line }),
          readLine: () =>
            terminalRef.current?.readLine() ?? Promise.resolve(""),
        };
        editorDispatch({ type: "setBottomTab", tab: "terminal" });
        runDispatch({ type: "clearTerminalErrors" });
        sink.write(`\r\n\x1b[36m$ run ${entry}\x1b[0m\r\n`);
        const exitCode = entry.endsWith(".py")
          ? await runPythonWorkspace(entry, allFiles, sink)
          : entry.endsWith(".java")
            ? await runJavaWorkspace(entry, allFiles, sink)
            : entry.endsWith(".c")
              ? await runCWorkspace(entry, allFiles, sink)
              : runJsOrTsFallback(entry, allFiles, sink);
        runDispatch({ type: "setStatus", status: exitCode === 0 ? "stopped" : "error" });
        return;
      }

      runDispatch({
        type: "setStatus",
        status: "unsupported",
        errorMessage: support.reason ?? "WebContainer unsupported",
      });
      return;
    }

    runAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;

    runDispatch({ type: "clearTerminalErrors" });
    runDispatch({ type: "setPreview", url: null, port: null });

    try {
      await mountAndRunProject(
        getAllFiles(),
        {
          write: (chunk) => terminalRef.current?.write(chunk),
          readLine: () =>
            terminalRef.current?.readLine() ?? Promise.resolve(""),
        },
        {
          onStatus: (nextStatus, detail) => {
            runDispatch({
              type: "setStatus",
              status: nextStatus,
              errorMessage: detail ?? null,
            });
          },
          onServerReady: (url, port) => {
            runDispatch({ type: "setPreview", url, port });
          },
          onErrorLine: (line) => {
            runDispatch({ type: "pushTerminalError", line });
          },
        },
        {
          projectId: project.id,
          activeFile,
          signal: controller.signal,
        }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        runDispatch({
          type: "setStatus",
          status: "error",
          errorMessage: err instanceof Error ? err.message : "Run failed",
        });
      }
    }
  }, [activeFile, getAllFiles, project.id, runDispatch]);

  const handleStopProject = useCallback(async () => {
    runAbortRef.current?.abort();
    await stopActiveProcess();
    runDispatch({ type: "setStatus", status: "stopped" });
    runDispatch({ type: "setPreview", url: null, port: null });
    terminalRef.current?.write("\r\n\x1b[33mDev server stopped.\x1b[0m\r\n");
  }, [runDispatch]);

  const handleFixWithAi = useCallback(
    (errorsOverride?: string[]) => {
      const errs = errorsOverride ?? terminalErrors;
      const errBlock =
        errs.length > 0
          ? errs.slice(-10).join("\n")
          : getRecentTerminalOutput(30);
      editorDispatch({ type: "setPanel", panel: "chat", open: true });
      chatDispatch({ type: "setMode", mode: "chat" });
      setExternalPromptRequest({
        id: Date.now(),
        prompt: `Fix the following build/runtime error in this project and provide the corrected full file(s):\n\`\`\`\n${errBlock}\n\`\`\``,
      });
    },
    [chatDispatch, editorDispatch, terminalErrors]
  );

  const agentEnv: AgentToolEnvironment = useMemo(
    () => ({
      listFiles: async () =>
        Array.from(filesMapRef.current.keys()).sort(),
      readFile: async (p) => {
        const clean = assertSafeProjectPath(p);
        if (!filesMapRef.current.has(clean)) {
          throw new Error(`File "${clean}" does not exist.`);
        }
        return filesMapRef.current.get(clean)!;
      },
      stageOrWriteFile: async (p, content) => {
        const clean = assertSafeProjectPath(p);
        if (settings.agentApprovalMode) {
          editorDispatch({
            type: "stageDiffs",
            diffs: [
              {
                id: `agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                path: clean,
                originalContent: filesMapRef.current.get(clean) ?? "",
                newContent: content,
                source: "agent",
              },
            ],
          });
          return { staged: true };
        }
        await applyContentProgrammatically(clean, content);
        return { staged: false };
      },
      confirmCommand: settings.agentApprovalMode
        ? (command: string) =>
            new Promise<boolean>((resolve) => {
              setPendingCommand({ command, resolve });
            })
        : undefined,
      runNpmCommand: async (bin, args) => {
        if (!isWebContainerSupported().supported) {
          return {
            exitCode: 1,
            output: "WebContainer is not supported in this browser environment.",
          };
        }
        terminalRef.current?.write(
          `\r\n\x1b[35m[Agent] $ ${bin} ${args.join(" ")}\x1b[0m\r\n`
        );
        return await runWebContainerCommand(
          bin,
          args,
          {
            write: (chunk) => terminalRef.current?.write(chunk),
          },
          getAllFiles()
        );
      },
      readTerminalOutput: async (lines = 60) => getRecentTerminalOutput(lines),
    }),
    [applyContentProgrammatically, editorDispatch, getAllFiles, settings.agentApprovalMode]
  );

  // Cleanup timers & WebContainer process on unmount
  useEffect(() => {
    const wcTimers = wcWriteTimersRef.current;
    return () => {
      if (dbSaveTimerRef.current) clearTimeout(dbSaveTimerRef.current);
      for (const t of wcTimers.values()) clearTimeout(t);
      runAbortRef.current?.abort();
      stopActiveProcess().catch(() => {});
    };
  }, []);

  const hasUnsaved = Object.values(dirty).some(Boolean);
  const isBusy =
    status === "booting" ||
    status === "mounting" ||
    status === "installing" ||
    status === "starting";

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top IDE Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-card px-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <HintTooltip label="Back to Projects Dashboard">
            <Link
              href="/"
              className="group flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 hover:bg-secondary/75 hover:text-foreground"
            >
              <ArrowLeft className="size-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
              <span>Projects</span>
            </Link>
          </HintTooltip>

          <HintTooltip
            label={`${project.name} (${project.template})`}
            shortcut={
              savingStatus === "saving"
                ? "Saving..."
                : hasUnsaved
                  ? "Unsaved changes"
                  : "Synced"
            }
          >
            <div className="group flex items-center gap-2 min-w-0 rounded-md px-2 py-1 transition-colors hover:bg-secondary/75 cursor-default">
              <TemplateLogo templateId={project.template} size="sm" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground transition-colors group-hover:text-[var(--accent-orange-ink)]">
                {project.name}
              </span>
              <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors group-hover:border-[var(--accent-orange)]/45 group-hover:text-foreground">
                {project.template}
              </span>
              {savingStatus === "saving" ? (
                <span className="font-mono text-[11px] text-muted-foreground">
                  Saving
                </span>
              ) : hasUnsaved ? (
                <span className="flex items-center gap-1 font-mono text-[11px] text-[var(--accent-orange-ink)]">
                  <span className="size-1.5 rounded-full bg-[var(--accent-orange)]" />
                  Unsaved
                </span>
              ) : savingStatus === "saved" ? (
                <span className="flex items-center gap-1 font-mono text-[11px] text-foreground/85">
                  <span className="size-1.5 rounded-full bg-foreground/60" />
                  Synced
                </span>
              ) : null}
            </div>
          </HintTooltip>
        </div>

        {/* Center Runtime Controls */}
        <div className="flex items-center gap-1.5">
          {status === "running" || isBusy ? (
            <>
              <HintTooltip label="Restart workspace runtime">
                <button
                  type="button"
                  onClick={handleRunProject}
                  disabled={isBusy}
                  className="flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="size-3.5 animate-spin text-[var(--accent-orange-ink)]" />
                  ) : (
                    <span className="relative flex size-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FF6B00] opacity-60" />
                      <span className="relative inline-flex size-2 rounded-full bg-[#FF6B00]" />
                    </span>
                  )}
                  <span>{isBusy ? status : "Restart"}</span>
                </button>
              </HintTooltip>
              <HintTooltip label="Stop active process">
                <button
                  type="button"
                  onClick={handleStopProject}
                  className="flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive transition-all duration-150 hover:bg-destructive/20"
                >
                  <Square className="size-3" />
                  Stop
                </button>
              </HintTooltip>
            </>
          ) : (
            <HintTooltip label="Boot WebContainer & execute project">
              <button
                type="button"
                onClick={handleRunProject}
                className="glow-cta flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold text-[#050505] transition-all duration-150 hover:-translate-y-[1px] active:translate-y-0"
              >
                <Play className="size-3.5 fill-current" />
                Run Project
              </button>
            </HintTooltip>
          )}

          {terminalErrors.length > 0 && (
            <HintTooltip label="Send captured errors to AI Assistant">
              <button
                type="button"
                onClick={() => handleFixWithAi()}
                className="flex items-center gap-1 rounded-md border border-[var(--accent-orange)]/50 bg-[var(--accent-orange-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-orange-ink)] transition-all duration-150 hover:opacity-90"
              >
                <Sparkles className="size-3.5" />
                Fix with AI
              </button>
            </HintTooltip>
          )}
        </div>

        {/* Right Panel Toggles & Tools */}
        <div className="flex items-center gap-1">
          <HintTooltip
            label={panels.explorer ? "Hide Explorer" : "Show Explorer"}
            shortcut="Files"
          >
            <button
              type="button"
              aria-label="Toggle Explorer"
              onClick={() =>
                editorDispatch({ type: "togglePanel", panel: "explorer" })
              }
              className={`rounded-md border p-1.5 transition-all duration-150 ${
                panels.explorer
                  ? "border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary/80 hover:text-foreground"
              }`}
            >
              <FolderTree className="size-4" />
            </button>
          </HintTooltip>
          <HintTooltip
            label={panels.terminal ? "Hide Terminal" : "Show Terminal"}
            shortcut="jsh"
          >
            <button
              type="button"
              aria-label="Toggle Terminal"
              onClick={() =>
                editorDispatch({ type: "togglePanel", panel: "terminal" })
              }
              className={`rounded-md border p-1.5 transition-all duration-150 ${
                panels.terminal
                  ? "border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary/80 hover:text-foreground"
              }`}
            >
              <TerminalSquare className="size-4" />
            </button>
          </HintTooltip>
          <HintTooltip
            label={panels.preview ? "Hide Preview" : "Show Preview"}
            shortcut="Live"
          >
            <button
              type="button"
              aria-label="Toggle Preview"
              onClick={() =>
                editorDispatch({ type: "togglePanel", panel: "preview" })
              }
              className={`rounded-md border p-1.5 transition-all duration-150 ${
                panels.preview
                  ? "border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary/80 hover:text-foreground"
              }`}
            >
              <Globe className="size-4" />
            </button>
          </HintTooltip>
          <HintTooltip
            label={panels.chat ? "Hide AI Assistant" : "Show AI Assistant"}
            shortcut="Chat"
          >
            <button
              type="button"
              aria-label="Toggle AI Assistant"
              onClick={() =>
                editorDispatch({ type: "togglePanel", panel: "chat" })
              }
              className={`rounded-md border p-1.5 transition-all duration-150 ${
                panels.chat
                  ? "border-[var(--accent-orange)]/45 bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary/80 hover:text-foreground"
              }`}
            >
              <Bot className="size-4" />
            </button>
          </HintTooltip>

          <div className="mx-1 h-4 w-px bg-border" />

          <HintTooltip label="Open Command Palette" shortcut="Ctrl+Shift+P">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 hover:bg-secondary/75 hover:text-foreground"
            >
              <CommandIcon className="size-3.5" />
              <span className="hidden sm:inline">Commands</span>
            </button>
          </HintTooltip>
          <ThemeToggle compact showLabel />
          <HintTooltip label="IDE & AI Settings" shortcut="Prefs">
            <button
              type="button"
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
              className="group rounded-md border border-transparent p-1.5 text-muted-foreground transition-all duration-150 hover:border-border hover:bg-secondary/80 hover:text-foreground"
            >
              <Settings2 className="size-4 transition-transform duration-200 group-hover:rotate-45" />
            </button>
          </HintTooltip>
          <HintTooltip label="Developer Profile & Logout" shortcut="Profile">
            <Link
              href="/profile"
              aria-label="Developer Profile"
              className="rounded-md border border-transparent p-1.5 text-muted-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/60 hover:bg-secondary/80 hover:text-[var(--accent-orange-ink)]"
            >
              <User className="size-4" />
            </Link>
          </HintTooltip>
        </div>
      </header>

      {/* Unsupported Browser / Isolation Warning Banner */}
      {crossOriginIsolated === false && !bannerDismissed && (
        <div className="flex items-center justify-between border-b border-[var(--accent-orange)]/35 bg-[var(--accent-orange-soft)] px-4 py-1.5 text-xs text-foreground">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0 text-[var(--accent-orange-ink)]" />
            <span>
              In-browser WebContainer execution requires Cross-Origin Isolation
              (COOP/COEP) and SharedArrayBuffer (recommended: Chrome or Edge).
              File editing and AI chat still work normally.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            className="ml-4 shrink-0 text-[var(--accent-orange-ink)] underline hover:text-foreground"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile-only pane switcher for small screens */}
      <nav
        aria-label="Mobile workspace panes"
        className="flex items-center gap-1 border-b border-border bg-card px-2 py-1 md:hidden"
      >
        <button
          type="button"
          onClick={() => editorDispatch({ type: "togglePanel", panel: "explorer" })}
          className={`min-h-9 flex-1 rounded px-2 text-xs font-medium transition-colors ${
            panels.explorer
              ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
              : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Files
        </button>
        <button
          type="button"
          onClick={() => editorDispatch({ type: "togglePanel", panel: "terminal" })}
          className={`min-h-9 flex-1 rounded px-2 text-xs font-medium transition-colors ${
            panels.terminal
              ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
              : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Terminal
        </button>
        <button
          type="button"
          onClick={() => editorDispatch({ type: "togglePanel", panel: "preview" })}
          className={`min-h-9 flex-1 rounded px-2 text-xs font-medium transition-colors ${
            panels.preview
              ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
              : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Preview
        </button>
        <button
          type="button"
          onClick={() => editorDispatch({ type: "togglePanel", panel: "chat" })}
          className={`min-h-9 flex-1 rounded px-2 text-xs font-medium transition-colors ${
            panels.chat
              ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
              : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          AI Chat
        </button>
      </nav>

      {/* Main Resizable IDE Panes */}
      <main className="flex-1 min-h-0">
        <ResizablePanelGroup
          id="ide-root-group"
          orientation="horizontal"
          className="h-full w-full"
        >
          {panels.explorer && (
            <>
              <ResizablePanel
                id="panel-explorer"
                defaultSize="18%"
                minSize="12%"
                maxSize="32%"
              >
                <FileTree
                  onCreateFile={handleCreateFile}
                  onCreateFolder={handleCreateFolder}
                  onRenamePath={handleRenamePath}
                  onDeletePath={handleDeletePath}
                />
              </ResizablePanel>
              <ResizableHandle className="bg-border transition-colors hover:bg-[#FF6B00]" />
            </>
          )}

          <ResizablePanel
            id="panel-center"
            defaultSize={panels.chat ? "52%" : "82%"}
            minSize="30%"
          >
            <ResizablePanelGroup
              id="ide-center-vertical"
              orientation="vertical"
              className="h-full w-full"
            >
              <ResizablePanel
                id="panel-editor"
                defaultSize={panels.terminal || panels.preview ? "64%" : "100%"}
                minSize="25%"
              >
                <Editor
                  getFileContent={getFileContent}
                  onEditorChange={handleEditorChange}
                  onSaveFile={handleSaveFile}
                  onAcceptDiff={handleAcceptDiff}
                  onRejectDiff={handleRejectDiff}
                  onAcceptAllDiffs={handleAcceptAllDiffs}
                  onRejectAllDiffs={handleRejectAllDiffs}
                  editorInstanceRef={editorInstanceRef}
                  monacoInstanceRef={monacoInstanceRef}
                />
              </ResizablePanel>

              {(panels.terminal || panels.preview) && (
                <>
                  <ResizableHandle className="bg-border transition-colors hover:bg-[#FF6B00]" />
                  <ResizablePanel
                    id="panel-bottom"
                    defaultSize="36%"
                    minSize="18%"
                  >
                    {panels.terminal && panels.preview ? (
                      <ResizablePanelGroup
                        id="ide-bottom-split"
                        orientation="horizontal"
                        className="h-full w-full"
                      >
                        <ResizablePanel
                          id="panel-terminal"
                          defaultSize="50%"
                          minSize="25%"
                        >
                          <Terminal
                            ref={terminalRef}
                            projectId={project.id}
                            getAllFiles={getAllFiles}
                            onFixWithAi={handleFixWithAi}
                          />
                        </ResizablePanel>
                        <ResizableHandle className="bg-border transition-colors hover:bg-[#FF6B00]" />
                        <ResizablePanel
                          id="panel-preview"
                          defaultSize="50%"
                          minSize="25%"
                        >
                          <Preview
                            onRunProject={handleRunProject}
                            getAllFiles={getAllFiles}
                            template={project.template}
                            previewRevision={previewRevision}
                          />
                        </ResizablePanel>
                      </ResizablePanelGroup>
                    ) : panels.terminal ? (
                      <Terminal
                        ref={terminalRef}
                        projectId={project.id}
                        getAllFiles={getAllFiles}
                        onFixWithAi={handleFixWithAi}
                      />
                    ) : (
                      <Preview
                        onRunProject={handleRunProject}
                        getAllFiles={getAllFiles}
                        template={project.template}
                        previewRevision={previewRevision}
                      />
                    )}
                  </ResizablePanel>
                </>
              )}
            </ResizablePanelGroup>
          </ResizablePanel>

          {panels.chat && (
            <>
              <ResizableHandle className="bg-border transition-colors hover:bg-[#FF6B00]" />
              <ResizablePanel
                id="panel-chat"
                defaultSize="30%"
                minSize="20%"
                maxSize="45%"
              >
                <ChatPanel
                  projectId={project.id}
                  getAllFiles={getAllFiles}
                  getFileContent={getFileContent}
                  agentEnv={agentEnv}
                  externalPromptRequest={externalPromptRequest}
                  pendingCommand={pendingCommand?.command ?? null}
                  onResolvePendingCommand={(approved) => {
                    pendingCommand?.resolve(approved);
                    setPendingCommand(null);
                  }}
                />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </main>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onSaveActive={() => {
          if (activeFile) handleSaveFile(activeFile);
        }}
        onRunProject={handleRunProject}
        onStopProject={handleStopProject}
        onOpenSettings={() => setSettingsOpen(true)}
        onFixWithAi={() => handleFixWithAi()}
      />
    </div>
  );
}

export function IDEWorkspace({ project }: { project: InitialProjectData }) {
  return (
    <IDEErrorBoundary>
      <EditorProvider
        projectId={project.id}
        initialPaths={project.files.map((f) => f.path)}
      >
        <ChatProvider
          initialChatId={project.chatId}
          initialMessages={project.messages}
        >
          <RunProvider>
            <IDEWorkspaceInner project={project} />
          </RunProvider>
        </ChatProvider>
      </EditorProvider>
    </IDEErrorBoundary>
  );
}
