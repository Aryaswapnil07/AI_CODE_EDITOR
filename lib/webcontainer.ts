"use client";

import {
  WebContainer,
  type FileSystemTree,
  type WebContainerProcess,
} from "@webcontainer/api";
import {
  runCWorkspace,
  runJavaWorkspace,
  runJsOrTsFallback,
  runPythonWorkspace,
} from "./browserRunners";
import {
  filesToWebContainerTree,
  getAncestorFolders,
  type ProjectFileRecord,
} from "./fileTree";
import { assertSafeProjectPath } from "./pathGuard";

let bootPromise: Promise<WebContainer> | null = null;
let activeDevProcess: WebContainerProcess | null = null;
let listenersRegistered = false;
let activeCallbacks: RunProjectCallbacks | null = null;
let activeSink: TerminalSink | null = null;
let hasMountedWorkspace = false;
let mountedProjectId: string | null = null;
let mountMutex: Promise<unknown> = Promise.resolve();

export interface TerminalSink {
  write: (chunk: string) => void;
  readLine?: (promptText?: string) => Promise<string>;
}

const terminalBuffer: string[] = [];
const MAX_BUFFER_LINES = 250;

export function appendTerminalBuffer(chunk: string) {
  const clean = chunk.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
  for (const line of clean.split(/\r?\n/)) {
    if (line.trim()) {
      terminalBuffer.push(line);
      if (terminalBuffer.length > MAX_BUFFER_LINES) {
        terminalBuffer.shift();
      }
    }
  }
}

export function getRecentTerminalOutput(maxLines = 80): string {
  return terminalBuffer.slice(-maxLines).join("\n");
}

export function isBuildOrRuntimeErrorLine(line: string): boolean {
  const clean = line.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").trim();
  if (!clean) return false;
  return (
    /\b(Error|SyntaxError|TypeError|ReferenceError|ERR!|ENOENT|Failed to resolve|Pre-transform error|Internal server error|TS\d{4}:)\b/i.test(
      clean
    ) || clean.includes("[vite] Internal server error")
  );
}

/**
 * Checks whether the current browser context supports WebContainers
 * (Secure Context + Cross-Origin Isolation + SharedArrayBuffer).
 */
export function isWebContainerSupported(): {
  supported: boolean;
  reason?: string;
} {
  if (typeof window === "undefined") {
    return { supported: false, reason: "Server environment" };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason:
        "WebContainers require a secure context (open via http://localhost:3000 or HTTPS).",
    };
  }
  if (!window.crossOriginIsolated) {
    return {
      supported: false,
      reason:
        "Cross-origin isolation (COOP/COEP) is not active on this page.",
    };
  }
  if (typeof SharedArrayBuffer === "undefined") {
    return {
      supported: false,
      reason:
        "SharedArrayBuffer is unavailable in this browser. Use Chrome or Edge.",
    };
  }
  return { supported: true };
}

/**
 * Singleton WebContainer boot guard — prevents double boot under React Strict Mode.
 */
export async function getWebContainer(): Promise<WebContainer> {
  if (!bootPromise) {
    bootPromise = WebContainer.boot({
      coep: "credentialless",
      forwardPreviewErrors: true,
    }).catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  return bootPromise;
}

function registerContainerListeners(wc: WebContainer) {
  if (listenersRegistered) return;
  listenersRegistered = true;

  wc.on("server-ready", (port, url) => {
    activeSink?.write(`\r\n\x1b[32m✓ Server ready on ${url} (port ${port})\x1b[0m\r\n`);
    activeCallbacks?.onServerReady(url, port);
    activeCallbacks?.onStatus("running");
  });

  wc.on("error", (err) => {
    const msg = err?.message || "WebContainer internal error";
    activeSink?.write(`\r\n\x1b[31m[WebContainer Error] ${msg}\x1b[0m\r\n`);
    activeCallbacks?.onErrorLine?.(msg);
    activeCallbacks?.onStatus("error", msg);
  });

  wc.on("preview-message", (msg) => {
    if ("message" in msg && typeof msg.message === "string") {
      const text = `[Preview ${msg.type}] ${msg.message}`;
      appendTerminalBuffer(text);
      activeCallbacks?.onErrorLine?.(text);
    }
  });
}

export function hasActiveDevProcess(): boolean {
  return activeDevProcess !== null;
}

export async function stopActiveProcess(): Promise<void> {
  if (activeDevProcess) {
    try {
      activeDevProcess.kill();
    } catch {
      // Process may already have exited
    }
    activeDevProcess = null;
  }
}

function pipeProcessOutput(
  proc: WebContainerProcess,
  sink: TerminalSink,
  onErrorLine?: (line: string) => void
) {
  proc.output
    .pipeTo(
      new WritableStream<string>({
        write(data) {
          sink.write(data);
          appendTerminalBuffer(data);
          if (onErrorLine) {
            const clean = data.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
            for (const line of clean.split(/\r?\n/)) {
              if (isBuildOrRuntimeErrorLine(line)) {
                onErrorLine(line);
              }
            }
          }
        },
      })
    )
    .catch(() => {
      // Stream closes on process kill
    });
}

export interface RunProjectCallbacks {
  onStatus: (
    status:
      | "booting"
      | "mounting"
      | "installing"
      | "starting"
      | "running"
      | "error"
      | "stopped",
    detail?: string
  ) => void;
  onServerReady: (url: string, port: number) => void;
  onErrorLine?: (line: string) => void;
}

function packageJsonHasDependencies(files: ProjectFileRecord[]): boolean {
  const pkgFile = files.find((f) => f.path === "package.json");
  if (!pkgFile) return false;
  try {
    const pkg = JSON.parse(pkgFile.content) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const depCount = Object.keys(pkg.dependencies ?? {}).length;
    const devDepCount = Object.keys(pkg.devDependencies ?? {}).length;
    return depCount + devDepCount > 0;
  } catch {
    return true;
  }
}

function getPackageRunCommand(
  files: ProjectFileRecord[]
): { bin: string; args: string[]; label: string } | null {
  const pkgFile = files.find((f) => f.path === "package.json");
  if (!pkgFile) return null;
  try {
    const pkg = JSON.parse(pkgFile.content) as {
      scripts?: Record<string, string>;
      main?: string;
    };
    if (pkg.scripts?.dev) {
      return { bin: "npm", args: ["run", "dev"], label: "npm run dev" };
    }
    if (pkg.scripts?.start) {
      return { bin: "npm", args: ["start"], label: "npm start" };
    }
    if (pkg.main) {
      return { bin: "node", args: [pkg.main], label: `node ${pkg.main}` };
    }
  } catch {
    return { bin: "npm", args: ["run", "dev"], label: "npm run dev" };
  }
  return null;
}

async function clearContainerWorkspace(wc: WebContainer): Promise<void> {
  try {
    const entries = await wc.fs.readdir(".");
    for (const entry of entries) {
      await wc.fs.rm(entry, { recursive: true, force: true }).catch(() => {});
    }
  } catch {
    // Ignore cleanup errors on empty workspace
  }
}

/**
 * Serializes workspace mounts across shell startup and Run Project calls.
 * Cleans stale entries when switching to a different projectId while preserving
 * node_modules across repeated runs of the same project.
 */
export async function syncWorkspaceFiles(
  files: ProjectFileRecord[],
  projectId?: string
): Promise<WebContainer> {
  const task = mountMutex.then(async () => {
    const wc = await getWebContainer();
    registerContainerListeners(wc);

    if (projectId && mountedProjectId && mountedProjectId !== projectId) {
      await clearContainerWorkspace(wc);
      hasMountedWorkspace = false;
    }

    const tree: FileSystemTree = filesToWebContainerTree(files);
    await wc.mount(tree);
    hasMountedWorkspace = true;
    if (projectId) {
      mountedProjectId = projectId;
    }
    return wc;
  });

  mountMutex = task.catch(() => {});
  return task;
}

/**
 * Ensures the given project files are mounted into the WebContainer before
 * executing ad-hoc commands (such as agent `npm run build`).
 */
export async function ensureProjectMounted(
  files: ProjectFileRecord[],
  projectId?: string
): Promise<WebContainer> {
  if (hasMountedWorkspace && (!projectId || mountedProjectId === projectId)) {
    const wc = await getWebContainer();
    registerContainerListeners(wc);
    return wc;
  }
  return syncWorkspaceFiles(files, projectId);
}

export interface WebContainerShellSession {
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  dispose: () => void;
}

/**
 * Spawns an interactive WebContainer `jsh` shell attached to the xterm UI.
 */
export async function startWebContainerShell(options: {
  projectId: string;
  files: ProjectFileRecord[];
  cols: number;
  rows: number;
  onData: (chunk: string) => void;
  onExit?: (code: number) => void;
}): Promise<WebContainerShellSession> {
  const wc = await syncWorkspaceFiles(options.files, options.projectId);
  const proc = await wc.spawn("jsh", {
    terminal: {
      cols: Math.max(20, options.cols),
      rows: Math.max(5, options.rows),
    },
  });

  let disposed = false;
  const writer = proc.input.getWriter();

  proc.output
    .pipeTo(
      new WritableStream<string>({
        write(chunk) {
          if (disposed) return;
          options.onData(chunk);
          appendTerminalBuffer(chunk);
        },
      })
    )
    .catch(() => {
      // Closed on dispose
    });

  proc.exit
    .then((code) => {
      if (!disposed) {
        options.onExit?.(code);
      }
    })
    .catch(() => {});

  return {
    write(data: string) {
      if (disposed) return;
      writer.write(data).catch(() => {});
    },
    resize(cols: number, rows: number) {
      if (disposed) return;
      try {
        proc.resize({
          cols: Math.max(20, cols),
          rows: Math.max(5, rows),
        });
      } catch {
        // Ignore resize race
      }
    },
    dispose() {
      disposed = true;
      try {
        proc.kill();
      } catch {
        // Already exited
      }
    },
  };
}

/**
 * Mounts project files into the singleton WebContainer, runs npm install if
 * dependencies exist, and starts the dev server or single-file Node runner.
 */
export async function mountAndRunProject(
  files: ProjectFileRecord[],
  sink: TerminalSink,
  callbacks: RunProjectCallbacks,
  options?: {
    projectId?: string;
    activeFile?: string | null;
    skipInstall?: boolean;
    signal?: AbortSignal;
  }
): Promise<void> {
  activeCallbacks = callbacks;
  activeSink = sink;
  await stopActiveProcess();

  callbacks.onStatus("booting");
  const wc = await getWebContainer();
  if (options?.signal?.aborted) return;

  registerContainerListeners(wc);

  callbacks.onStatus("mounting");
  await syncWorkspaceFiles(files, options?.projectId);
  if (options?.signal?.aborted) return;

  const pkgRun = getPackageRunCommand(files);
  const directJsEntry =
    !pkgRun &&
    options?.activeFile &&
    /\.(js|mjs|cjs)$/i.test(options.activeFile)
      ? options.activeFile
      : !pkgRun
        ? files.find((f) => /^(main|index)\.(js|mjs|cjs)$/i.test(f.path))?.path ??
          null
        : null;

  if (!pkgRun && !directJsEntry) {
    const active = options?.activeFile ?? "";
    const isPy = active.endsWith(".py") || files.some((f) => f.path.endsWith(".py"));
    const isJava = active.endsWith(".java") || files.some((f) => f.path.endsWith(".java"));
    const isC = active.endsWith(".c") || files.some((f) => f.path.endsWith(".c"));
    const isTs = active.endsWith(".ts") || files.some((f) => f.path.endsWith(".ts"));

    const runnerSink = {
      write: (chunk: string) => {
        sink.write(chunk);
        appendTerminalBuffer(chunk);
      },
      onErrorLine: callbacks.onErrorLine,
      readLine: sink.readLine,
    };

    if (isPy) {
      const pyFile =
        (active.endsWith(".py") ? active : null) ??
        files.find((f) => f.path === "main.py")?.path ??
        files.find((f) => f.path.endsWith(".py"))!.path;
      sink.write(`\r\n\x1b[36m$ python3 ${pyFile}\x1b[0m\r\n`);
      const code = await runPythonWorkspace(pyFile, files, runnerSink);
      callbacks.onStatus(code === 0 ? "stopped" : "error");
      return;
    }

    if (isJava) {
      const javaFile =
        (active.endsWith(".java") ? active : null) ??
        files.find((f) => f.path === "Main.java")?.path ??
        files.find((f) => f.path.endsWith(".java"))!.path;
      sink.write(`\r\n\x1b[36m$ javac ${javaFile} && java ${javaFile.replace(/\.java$/, "")}\x1b[0m\r\n`);
      const code = await runJavaWorkspace(javaFile, files, runnerSink);
      callbacks.onStatus(code === 0 ? "stopped" : "error");
      return;
    }

    if (isC) {
      const cFile =
        (active.endsWith(".c") ? active : null) ??
        files.find((f) => f.path === "main.c")?.path ??
        files.find((f) => f.path.endsWith(".c"))!.path;
      sink.write(`\r\n\x1b[36m$ gcc -Wall -Wextra -std=c11 ${cFile} -o app && ./app\x1b[0m\r\n`);
      const code = await runCWorkspace(cFile, files, runnerSink);
      callbacks.onStatus(code === 0 ? "stopped" : "error");
      return;
    }

    if (isTs) {
      const tsFile =
        (active.endsWith(".ts") ? active : null) ??
        files.find((f) => f.path.endsWith(".ts"))!.path;
      sink.write(`\r\n\x1b[36m$ tsx ${tsFile}\x1b[0m\r\n`);
      const code = runJsOrTsFallback(tsFile, files, runnerSink);
      callbacks.onStatus(code === 0 ? "stopped" : "error");
      return;
    }

    sink.write(
      `\r\n\x1b[33mWorkspace files synced inside WebContainer.\x1b[0m\r\n`
    );
    sink.write(
      `\x1b[90mNo package.json found. Type commands below (python3, javac, gcc, node, npm) or add a package.json.\x1b[0m\r\n`
    );
    callbacks.onStatus("stopped");
    return;
  }

  if (pkgRun) {
    const hasDeps = packageJsonHasDependencies(files);
    let needsInstall = hasDeps && !options?.skipInstall;

    if (hasDeps && !needsInstall) {
      try {
        await wc.fs.readdir("node_modules");
      } catch {
        needsInstall = true;
      }
    }

    if (needsInstall) {
      callbacks.onStatus("installing");
      sink.write("\r\n\x1b[36m$ npm install\x1b[0m\r\n");
      const installProc = await wc.spawn("npm", ["install"]);
      pipeProcessOutput(installProc, sink, callbacks.onErrorLine);

      const exitCode = await installProc.exit;
      if (options?.signal?.aborted) return;
      if (exitCode !== 0) {
        callbacks.onStatus("error", `npm install exited with code ${exitCode}`);
        throw new Error(`npm install failed (exit ${exitCode})`);
      }
    }
  }

  const runCmd = pkgRun ?? {
    bin: "node",
    args: [directJsEntry!],
    label: `node ${directJsEntry}`,
  };

  callbacks.onStatus("starting");
  sink.write(`\r\n\x1b[36m$ ${runCmd.label}\x1b[0m\r\n`);
  const devProc = await wc.spawn(runCmd.bin, runCmd.args);
  activeDevProcess = devProc;
  pipeProcessOutput(devProc, sink, callbacks.onErrorLine);

  devProc.exit.then((code) => {
    if (activeDevProcess === devProc) {
      activeDevProcess = null;
      if (code !== 0 && code !== 143) {
        callbacks.onStatus("error", `Process exited with code ${code}`);
      } else {
        if (code === 0) {
          sink.write("\r\n\x1b[90mProcess exited with code 0.\x1b[0m\r\n");
        }
        callbacks.onStatus("stopped");
      }
    }
  });
}

/**
 * Writes a single file into the running WebContainer, creating parent directories if needed.
 */
export async function writeWebContainerFile(
  rawPath: string,
  content: string
): Promise<void> {
  const cleanPath = assertSafeProjectPath(rawPath);
  const wc = await getWebContainer();
  const ancestors = getAncestorFolders(cleanPath);
  for (const dir of ancestors) {
    await wc.fs.mkdir(dir, { recursive: true });
  }
  await wc.fs.writeFile(cleanPath, content);
}

/**
 * Removes a file or folder inside the running WebContainer.
 */
export async function removeWebContainerPath(rawPath: string): Promise<void> {
  const cleanPath = assertSafeProjectPath(rawPath);
  const wc = await getWebContainer();
  await wc.fs.rm(cleanPath, { recursive: true, force: true });
}

/**
 * Runs an already-validated command inside the WebContainer with a timeout.
 */
export async function runWebContainerCommand(
  bin: string,
  args: string[],
  sink?: TerminalSink,
  filesToEnsureMount?: ProjectFileRecord[],
  timeoutMs = 60_000
): Promise<{ exitCode: number; output: string }> {
  const wc = filesToEnsureMount
    ? await ensureProjectMounted(filesToEnsureMount)
    : await getWebContainer();
  registerContainerListeners(wc);

  const proc = await wc.spawn(bin, args);
  let captured = "";

  const readerPromise = proc.output
    .pipeTo(
      new WritableStream<string>({
        write(chunk) {
          captured += chunk;
          sink?.write(chunk);
          appendTerminalBuffer(chunk);
        },
      })
    )
    .catch(() => {});

  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // Ignore
    }
  }, timeoutMs);

  const exitCode = await proc.exit;
  clearTimeout(timer);
  await readerPromise;

  return {
    exitCode,
    output: captured.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, ""),
  };
}
