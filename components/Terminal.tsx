"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import "@xterm/xterm/css/xterm.css";
import {
  AlertTriangle,
  Play,
  RotateCcw,
  Sparkles,
  Terminal as TerminalIcon,
  Trash2,
} from "lucide-react";
import {
  executeCustomLanguageCommand,
  isCustomLanguageCommand,
  runCWorkspace,
  runJavaWorkspace,
  runJsOrTsFallback,
  runPythonWorkspace,
} from "@/lib/browserRunners";
import type { ProjectFileRecord } from "@/lib/fileTree";
import {
  appendTerminalBuffer,
  hasActiveDevProcess,
  startWebContainerShell,
  stopActiveProcess,
  type WebContainerShellSession,
} from "@/lib/webcontainer";
import { useEditor, useEditorDispatch } from "@/state/EditorContext";
import { useRun, useRunDispatch } from "@/state/RunContext";
import { useTheme, type ThemeMode } from "@/state/ThemeContext";
import { HintTooltip } from "./HintTooltip";

export interface TerminalHandle {
  write: (data: string) => void;
  clear: () => void;
  focus: () => void;
  readLine: () => Promise<string>;
}

interface TerminalProps {
  projectId: string;
  getAllFiles: () => ProjectFileRecord[];
  onFixWithAi: (errors: string[]) => void;
}

function getXtermTheme(theme: ThemeMode) {
  if (theme === "light") {
    return {
      background: "#F5F5F5",
      foreground: "#0A0A0A",
      cursor: "#EA580C",
      selectionBackground: "#FF6B0033",
      black: "#0A0A0A",
      red: "#DC2626",
      green: "#171717",
      yellow: "#D94E00",
      blue: "#EA580C",
      magenta: "#C2410C",
      cyan: "#404040",
      white: "#737373",
    };
  }
  return {
    background: "#050505",
    foreground: "#FFFFFF",
    cursor: "#FF6B00",
    selectionBackground: "#FF6B0040",
    black: "#121212",
    red: "#EF4444",
    green: "#FFFFFF",
    yellow: "#FF8A3D",
    blue: "#FF6B00",
    magenta: "#FB923C",
    cyan: "#FFFFFF",
    white: "#FFFFFF",
  };
}

export const Terminal = forwardRef<TerminalHandle, TerminalProps>(
  function Terminal({ projectId, getAllFiles, onFixWithAi }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<import("@xterm/xterm").Terminal | null>(null);
    const fitRef = useRef<import("@xterm/addon-fit").FitAddon | null>(null);
    const shellRef = useRef<WebContainerShellSession | null>(null);
    const pendingWritesRef = useRef<string[]>([]);

    const getAllFilesRef = useRef(getAllFiles);
    getAllFilesRef.current = getAllFiles;

    const { activeFile, bottomTab } = useEditor();
    const activeFileRef = useRef(activeFile);
    activeFileRef.current = activeFile;
    const editorDispatch = useEditorDispatch();
    const { terminalErrors, crossOriginIsolated } = useRun();
    const runDispatch = useRunDispatch();
    const runDispatchRef = useRef(runDispatch);
    runDispatchRef.current = runDispatch;
    const { theme } = useTheme();
    const themeRef = useRef<ThemeMode>(theme);
    themeRef.current = theme;

    const [termReady, setTermReady] = useState(false);
    const [jshResolvedKey, setJshResolvedKey] = useState<string | null>(null);
    const [shellErrorKey, setShellErrorKey] = useState<string | null>(null);
    const [shellNonce, setShellNonce] = useState(0);

    const currentShellKey = `${projectId}:${String(crossOriginIsolated)}:${shellNonce}`;
    const shellStatus: "connecting" | "jsh" | "fallback" =
      crossOriginIsolated === false || shellErrorKey === currentShellKey
        ? "fallback"
        : jshResolvedKey === currentShellKey
          ? "jsh"
          : "connecting";

    // Fallback line-editor & custom command line tracker
    const fallbackLineRef = useRef("");
    const fallbackHistoryRef = useRef<string[]>([]);
    const fallbackHistIdxRef = useRef(-1);
    const jshLineRef = useRef("");
    const stdinWaiterRef = useRef<{
      buffer: string;
      resolve: (line: string) => void;
      reject: (err: Error) => void;
    } | null>(null);

    const requestStdinLine = useCallback(() => {
      if (stdinWaiterRef.current) {
        stdinWaiterRef.current.reject(new Error("Stdin superseded"));
        stdinWaiterRef.current = null;
      }
      termRef.current?.focus();
      return new Promise<string>((resolve, reject) => {
        stdinWaiterRef.current = { buffer: "", resolve, reject };
      });
    }, []);

    const makeInteractiveSink = useCallback(
      (term: import("@xterm/xterm").Terminal) => ({
        write: (chunk: string) => {
          term.write(chunk);
          appendTerminalBuffer(chunk);
        },
        onErrorLine: (line: string) =>
          runDispatchRef.current({ type: "pushTerminalError", line }),
        readLine: () => requestStdinLine(),
      }),
      [requestStdinLine]
    );

    useImperativeHandle(
      ref,
      () => ({
        write(data: string) {
          if (termRef.current) {
            termRef.current.write(data);
          } else {
            pendingWritesRef.current.push(data);
          }
        },
        clear() {
          termRef.current?.clear();
          runDispatch({ type: "clearTerminalErrors" });
        },
        focus() {
          termRef.current?.focus();
        },
        readLine() {
          return requestStdinLine();
        },
      }),
      [requestStdinLine, runDispatch]
    );

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      let disposed = false;
      let resizeObserver: ResizeObserver | null = null;
      let dataDisposable: { dispose: () => void } | null = null;

      const writeFallbackPrompt = (term: import("@xterm/xterm").Terminal) => {
        term.write("\r\n\x1b[33maether\x1b[0m $ ");
      };

      const runFallbackCommand = async (
        term: import("@xterm/xterm").Terminal,
        rawCmd: string
      ) => {
        const trimmed = rawCmd.trim();
        if (!trimmed) return;
        fallbackHistoryRef.current.unshift(trimmed);
        fallbackHistIdxRef.current = -1;

        const [cmd, ...rest] = trimmed.split(/\s+/);
        const arg = rest.join(" ");
        const files = getAllFilesRef.current();
        const sink = makeInteractiveSink(term);

        if (isCustomLanguageCommand(trimmed)) {
          term.writeln("");
          await executeCustomLanguageCommand(trimmed, files, sink);
          return;
        }

        if (cmd === "node") {
          term.writeln("");
          runJsOrTsFallback(arg || "main.js", files, sink);
        } else if (cmd === "help") {
          term.writeln(
            "\r\nAvailable commands: python3 <file.py>, javac <file.java> && java <Class>, gcc <file.c> && ./app, node <file.js>, tsx <file.ts>, ls, cat <file>, pwd, echo, clear"
          );
          term.writeln(
            "\x1b[90mFull Node.js & npm shell activates automatically when Cross-Origin Isolation is active.\x1b[0m"
          );
        } else if (cmd === "clear" || cmd === "cls") {
          term.clear();
        } else if (cmd === "pwd") {
          term.writeln("\r\n/workspace");
        } else if (cmd === "ls") {
          term.writeln("");
          for (const f of files) {
            term.writeln(`  ${f.path}`);
          }
        } else if (cmd === "cat") {
          const match = files.find((f) => f.path === arg);
          if (!match) {
            term.writeln(`\r\ncat: ${arg || "(missing path)"}: No such file`);
          } else {
            term.writeln("");
            for (const line of match.content.split(/\r?\n/)) {
              term.writeln(line);
            }
          }
        } else if (cmd === "echo") {
          term.writeln(`\r\n${arg}`);
        } else {
          term.writeln(
            `\r\n${cmd}: interactive Node/npm commands require Cross-Origin Isolation. Use python3, javac/java, gcc/./app, node, tsx, ls, cat, or type 'help'.`
          );
        }
      };

      async function initXterm() {
        const [{ Terminal: XTerm }, { FitAddon }] = await Promise.all([
          import("@xterm/xterm"),
          import("@xterm/addon-fit"),
        ]);

        if (disposed || !el) return;

        const term = new XTerm({
          cursorBlink: true,
          convertEol: true,
          fontSize: 12,
          lineHeight: 1.35,
          fontFamily:
            'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
          theme: getXtermTheme(themeRef.current),
        });

        const fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        term.open(el);
        fitAddon.fit();

        // Preserve app-wide shortcuts while letting all normal typing reach xterm
        term.attachCustomKeyEventHandler((ev) => {
          const mod = ev.ctrlKey || ev.metaKey;
          if (mod && ev.shiftKey && ev.key.toLowerCase() === "p") return false;
          if (mod && (ev.key.toLowerCase() === "k" || ev.key.toLowerCase() === "s")) {
            return false;
          }
          return true;
        });

        dataDisposable = term.onData((data) => {
          const stdinWaiter = stdinWaiterRef.current;
          if (stdinWaiter) {
            if (data === "\r") {
              const line = stdinWaiter.buffer;
              stdinWaiterRef.current = null;
              term.writeln("");
              appendTerminalBuffer(`${line}\n`);
              stdinWaiter.resolve(line);
              return;
            }
            if (data === "\x03") {
              stdinWaiterRef.current = null;
              term.writeln("^C");
              stdinWaiter.reject(new Error("Execution interrupted by user (Ctrl+C)"));
              return;
            }
            if (data === "\x7f") {
              if (stdinWaiter.buffer.length > 0) {
                stdinWaiter.buffer = stdinWaiter.buffer.slice(0, -1);
                term.write("\b \b");
              }
              return;
            }
            if (data >= " " && !data.startsWith("\x1b")) {
              stdinWaiter.buffer += data;
              term.write(data);
            }
            return;
          }

          if (shellRef.current) {
            if (data === "\r") {
              const typed = jshLineRef.current.trim();
              jshLineRef.current = "";
              if (typed && isCustomLanguageCommand(typed)) {
                const activeShell = shellRef.current;
                activeShell.write("\x15");
                term.writeln("");
                void executeCustomLanguageCommand(
                  typed,
                  getAllFilesRef.current(),
                  makeInteractiveSink(term)
                ).finally(() => {
                  activeShell.write("\r");
                });
                return;
              }
              shellRef.current.write(data);
              return;
            }
            if (data === "\x03") {
              jshLineRef.current = "";
              if (hasActiveDevProcess()) {
                stopActiveProcess().catch(() => {});
              }
            } else if (data === "\x7f") {
              jshLineRef.current = jshLineRef.current.slice(0, -1);
            } else if (data === "\x15") {
              jshLineRef.current = "";
            } else if (data >= " " && !data.startsWith("\x1b")) {
              jshLineRef.current += data;
            }
            shellRef.current.write(data);
            return;
          }

          // Local interactive fallback when shell isn't attached
          if (data === "\r") {
            const cmd = fallbackLineRef.current;
            fallbackLineRef.current = "";
            void runFallbackCommand(term, cmd).finally(() => {
              writeFallbackPrompt(term);
            });
          } else if (data === "\x03") {
            fallbackLineRef.current = "";
            term.write("^C");
            writeFallbackPrompt(term);
          } else if (data === "\x0c") {
            fallbackLineRef.current = "";
            term.clear();
            writeFallbackPrompt(term);
          } else if (data === "\x7f") {
            if (fallbackLineRef.current.length > 0) {
              fallbackLineRef.current = fallbackLineRef.current.slice(0, -1);
              term.write("\b \b");
            }
          } else if (data === "\x1b[A") {
            const hist = fallbackHistoryRef.current;
            const nextIdx = Math.min(hist.length - 1, fallbackHistIdxRef.current + 1);
            if (nextIdx >= 0 && hist[nextIdx] !== undefined) {
              while (fallbackLineRef.current.length > 0) {
                fallbackLineRef.current = fallbackLineRef.current.slice(0, -1);
                term.write("\b \b");
              }
              fallbackHistIdxRef.current = nextIdx;
              fallbackLineRef.current = hist[nextIdx];
              term.write(hist[nextIdx]);
            }
          } else if (data >= " " && data !== "\x7f") {
            fallbackLineRef.current += data;
            term.write(data);
          }
        });

        termRef.current = term;
        fitRef.current = fitAddon;
        setTermReady(true);

        if (pendingWritesRef.current.length > 0) {
          for (const chunk of pendingWritesRef.current) {
            term.write(chunk);
          }
          pendingWritesRef.current = [];
        }

        resizeObserver = new ResizeObserver(() => {
          try {
            fitAddon.fit();
            shellRef.current?.resize(term.cols, term.rows);
          } catch {
            // Ignore zero-size transitions
          }
        });
        resizeObserver.observe(el);
      }

      initXterm();

      return () => {
        disposed = true;
        if (stdinWaiterRef.current) {
          stdinWaiterRef.current.reject(new Error("Terminal disposed"));
          stdinWaiterRef.current = null;
        }
        dataDisposable?.dispose();
        resizeObserver?.disconnect();
        shellRef.current?.dispose();
        shellRef.current = null;
        termRef.current?.dispose();
        termRef.current = null;
        fitRef.current = null;
      };
    }, []);

    // Connect interactive WebContainer jsh shell (or fallback prompt) once xterm & isolation status are known
    useEffect(() => {
      const term = termRef.current;
      if (!termReady || !term || crossOriginIsolated === null) return;

      let cancelled = false;
      shellRef.current?.dispose();
      shellRef.current = null;

      if (!crossOriginIsolated) {
        term.writeln(
          "\x1b[90mLocal fallback shell ready (type 'help' or 'ls'). Enable COOP/COEP for full Node/WebContainer shell.\x1b[0m"
        );
        term.write("\x1b[33maether\x1b[0m $ ");
        return;
      }

      term.writeln("\x1b[90mBooting WebContainer shell (jsh)...\x1b[0m");

      startWebContainerShell({
        projectId,
        files: getAllFilesRef.current(),
        cols: term.cols,
        rows: term.rows,
        onData(chunk) {
          term.write(chunk);
        },
        onExit() {
          if (!cancelled) {
            shellRef.current = null;
            setJshResolvedKey((prev) => (prev === currentShellKey ? null : prev));
          }
        },
      })
        .then((session) => {
          if (cancelled) {
            session.dispose();
            return;
          }
          shellRef.current = session;
          setJshResolvedKey(currentShellKey);
          session.resize(term.cols, term.rows);
        })
        .catch((err) => {
          if (cancelled) return;
          setShellErrorKey(currentShellKey);
          const msg =
            err instanceof Error ? err.message : "Failed to start WebContainer shell";
          term.writeln(`\r\n\x1b[31m${msg}\x1b[0m`);
          term.write("\x1b[33maether\x1b[0m $ ");
        });

      return () => {
        cancelled = true;
        shellRef.current?.dispose();
        shellRef.current = null;
      };
    }, [projectId, crossOriginIsolated, termReady, shellNonce, currentShellKey]);

    useEffect(() => {
      if (termRef.current) {
        termRef.current.options.theme = getXtermTheme(theme);
      }
    }, [theme]);

    useEffect(() => {
      if (bottomTab === "terminal") {
        setTimeout(() => {
          try {
            fitRef.current?.fit();
            if (termRef.current) {
              shellRef.current?.resize(
                termRef.current.cols,
                termRef.current.rows
              );
              termRef.current.focus();
            }
          } catch {
            // Ignore
          }
        }, 50);
      }
    }, [bottomTab]);

    return (
      <div className="flex h-full flex-col bg-[var(--surface-void)] text-foreground">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border bg-card px-2">
          <div className="flex items-center gap-1">
            <HintTooltip label="Interactive shell output" side="top">
              <button
                type="button"
                onClick={() =>
                  editorDispatch({ type: "setBottomTab", tab: "terminal" })
                }
                className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors ${
                  bottomTab === "terminal"
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
              >
                <TerminalIcon className="size-3.5" />
                Terminal
              </button>
            </HintTooltip>

            <HintTooltip label="Captured runtime & build errors" side="top">
              <button
                type="button"
                onClick={() =>
                  editorDispatch({ type: "setBottomTab", tab: "problems" })
                }
                className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors ${
                  bottomTab === "problems"
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
              >
                <AlertTriangle
                  className={`size-3.5 ${
                    terminalErrors.length > 0 ? "text-[var(--accent-orange)]" : ""
                  }`}
                />
                Problems
                {terminalErrors.length > 0 && (
                  <span className="rounded-full bg-[var(--accent-orange-soft)] px-1.5 text-[10px] font-semibold text-[var(--accent-orange-ink)]">
                    {terminalErrors.length}
                  </span>
                )}
              </button>
            </HintTooltip>

            <HintTooltip
              label={
                shellStatus === "jsh"
                  ? "WebContainer interactive POSIX shell — click below and type commands"
                  : shellStatus === "fallback"
                    ? "Local interactive shell (help, ls, cat, pwd)"
                    : "Booting shell..."
              }
              side="top"
            >
              <span className="ml-1 hidden cursor-default rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-[var(--accent-orange)]/60 hover:text-foreground sm:inline">
                {shellStatus === "jsh"
                  ? "jsh ready"
                  : shellStatus === "fallback"
                    ? "local shell"
                    : "starting..."}
              </span>
            </HintTooltip>
          </div>

          <div className="flex items-center gap-1.5">
            <HintTooltip label="Run active source file in terminal" side="top">
              <button
                type="button"
                onClick={() => {
                  const term = termRef.current;
                  if (!term) return;
                  const files = getAllFilesRef.current();
                  const cur = activeFileRef.current ?? "";
                  const sink = makeInteractiveSink(term);
                  const target =
                    cur ||
                    files.find((f) => /\.(py|java|c|ts|js|mjs)$/.test(f.path))
                      ?.path ||
                    "";
                  if (!target) return;
                  editorDispatch({ type: "setBottomTab", tab: "terminal" });
                  term.writeln(`\r\n\x1b[36m$ run ${target}\x1b[0m`);
                  const runOp = target.endsWith(".py")
                    ? runPythonWorkspace(target, files, sink)
                    : target.endsWith(".java")
                      ? runJavaWorkspace(target, files, sink)
                      : target.endsWith(".c")
                        ? runCWorkspace(target, files, sink)
                        : Promise.resolve(runJsOrTsFallback(target, files, sink));
                  void runOp.finally(() => {
                    if (shellRef.current) {
                      shellRef.current.write("\r");
                    } else {
                      term.write("\r\n\x1b[33maether\x1b[0m $ ");
                    }
                  });
                }}
                className="flex items-center gap-1 rounded border border-[#FF6B00]/45 bg-[var(--accent-orange-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-orange-ink)] transition-opacity hover:opacity-90"
              >
                <Play className="size-3" />
                Run File
              </button>
            </HintTooltip>
            {terminalErrors.length > 0 && (
              <HintTooltip label="Send captured errors to AI Assistant" side="top">
                <button
                  type="button"
                  onClick={() => onFixWithAi(terminalErrors)}
                  className="flex items-center gap-1 rounded bg-[var(--accent-orange-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-orange-ink)] transition-opacity hover:opacity-90"
                >
                  <Sparkles className="size-3" />
                  Fix with AI
                </button>
              </HintTooltip>
            )}
            <HintTooltip label="Restart interactive shell" side="top">
              <button
                type="button"
                aria-label="Restart interactive shell"
                onClick={() => setShellNonce((n) => n + 1)}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <RotateCcw className="size-3.5" />
              </button>
            </HintTooltip>
            <HintTooltip label="Clear terminal and problems" side="top">
              <button
                type="button"
                aria-label="Clear Terminal and Errors"
                onClick={() => {
                  termRef.current?.clear();
                  runDispatch({ type: "clearTerminalErrors" });
                }}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
              </button>
            </HintTooltip>
          </div>
        </div>

        <div
          className="relative flex-1 min-h-0 cursor-text"
          onMouseDown={() => termRef.current?.focus()}
        >
          <div
            ref={containerRef}
            className={`h-full w-full p-2 ${
              bottomTab === "terminal" ? "block" : "hidden"
            }`}
          />

          {bottomTab === "problems" && (
            <div className="h-full overflow-y-auto p-3">
              {terminalErrors.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-[var(--ink-muted)]">
                  No build or runtime errors captured.
                </div>
              ) : (
                <div className="space-y-2">
                  {terminalErrors.map((err, idx) => (
                    <div
                      key={`${idx}-${err.slice(0, 24)}`}
                      className="flex items-start justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive"
                    >
                      <span className="break-all">{err}</span>
                      <button
                        type="button"
                        onClick={() => onFixWithAi([err])}
                        className="shrink-0 rounded bg-destructive/20 px-2 py-0.5 text-[11px] font-medium hover:bg-destructive/30"
                      >
                        Fix
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);
