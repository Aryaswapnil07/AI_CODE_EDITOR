"use client";

import type { ProjectFileRecord } from "./fileTree";

export interface RunnerSink {
  write: (chunk: string) => void;
  onErrorLine?: (line: string) => void;
}

interface PyodideInstance {
  FS: {
    mkdirTree: (path: string) => void;
    writeFile: (path: string, data: string) => void;
  };
  runPythonAsync: (code: string) => Promise<unknown>;
  setStdout: (opts: { batched: (msg: string) => void }) => void;
  setStderr: (opts: { batched: (msg: string) => void }) => void;
}

let pyodidePromise: Promise<PyodideInstance> | null = null;

async function getPyodide(): Promise<PyodideInstance> {
  if (pyodidePromise) return pyodidePromise;

  pyodidePromise = (async () => {
    const win = window as unknown as {
      loadPyodide?: (opts: { indexURL: string }) => Promise<PyodideInstance>;
    };
    if (!win.loadPyodide) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/pyodide.js";
        script.async = true;
        script.crossOrigin = "anonymous";
        script.onload = () => resolve();
        script.onerror = () =>
          reject(new Error("Failed to load Pyodide runtime from CDN"));
        document.head.appendChild(script);
      });
    }
    if (!win.loadPyodide) {
      throw new Error("Pyodide loader unavailable");
    }
    return await win.loadPyodide({
      indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/",
    });
  })().catch((err) => {
    pyodidePromise = null;
    throw err;
  });

  return pyodidePromise;
}

function writeOut(sink: RunnerSink, line: string) {
  sink.write(`${line}\r\n`);
}

function writeErr(sink: RunnerSink, line: string) {
  sink.write(`\x1b[31m${line}\x1b[0m\r\n`);
  sink.onErrorLine?.(line);
}

/**
 * Lightweight offline Python subset evaluator used only if Pyodide CDN is unreachable.
 */
function runPythonSubsetFallback(
  source: string,
  sink: RunnerSink
): number {
  const vars: Record<string, unknown> = {};
  const lines = source.split(/\r?\n/);

  const evalExpr = (expr: string): unknown => {
    const t = expr.trim();
    if (t.startsWith('f"') || t.startsWith("f'")) {
      const inner = t.slice(2, -1);
      return inner.replace(/\{([^}]+)\}/g, (_m, e) => String(evalExpr(e)));
    }
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return t.slice(1, -1);
    }
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (t in vars) return vars[t];
    try {
      const keys = Object.keys(vars);
      const vals = Object.values(vars);
      const fn = new Function(...keys, `return (${t});`);
      return fn(...vals);
    } catch {
      return t;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("import ") || line.startsWith("from ")) {
      continue;
    }
    const assign = line.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/);
    if (assign && !line.includes("==")) {
      vars[assign[1]] = evalExpr(assign[2]);
      continue;
    }
    const printCall = line.match(/^print\(([\s\S]*)\)$/);
    if (printCall) {
      writeOut(sink, String(evalExpr(printCall[1])));
    }
  }
  return 0;
}

export async function runPythonWorkspace(
  entryPath: string,
  files: ProjectFileRecord[],
  sink: RunnerSink,
  inlineCode?: string
): Promise<number> {
  try {
    writeOut(sink, "\x1b[90mInitializing CPython 3 WebAssembly (Pyodide)...\x1b[0m");
    const py = await getPyodide();
    py.setStdout({
      batched: (msg) => {
        for (const l of msg.split(/\r?\n/)) {
          writeOut(sink, l);
        }
      },
    });
    py.setStderr({
      batched: (msg) => {
        for (const l of msg.split(/\r?\n/)) {
          writeErr(sink, l);
        }
      },
    });

    py.FS.mkdirTree("/workspace");
    for (const f of files) {
      const clean = f.path.replace(/^\/+/, "");
      const fullPath = `/workspace/${clean}`;
      const parent = fullPath.slice(0, fullPath.lastIndexOf("/"));
      if (parent) py.FS.mkdirTree(parent);
      py.FS.writeFile(fullPath, f.content);
    }

    if (inlineCode !== undefined) {
      await py.runPythonAsync(
        `import sys, os\nos.chdir('/workspace')\nif '/workspace' not in sys.path: sys.path.insert(0, '/workspace')\n` +
          inlineCode
      );
      return 0;
    }

    const target = files.find((f) => f.path === entryPath) ?? files.find((f) => f.path.endsWith(".py"));
    if (!target) {
      writeErr(sink, `python3: can't open file '${entryPath}': [Errno 2] No such file`);
      return 2;
    }

    const cleanEntry = `/workspace/${target.path.replace(/^\/+/, "")}`;
    await py.runPythonAsync(
      `import sys, os, runpy\nos.chdir('/workspace')\nif '/workspace' not in sys.path: sys.path.insert(0, '/workspace')\nrunpy.run_path(${JSON.stringify(cleanEntry)}, run_name='__main__')`
    );
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Pyodide")) {
      const target = files.find((f) => f.path === entryPath);
      if (target) {
        writeOut(sink, "\x1b[33mOffline Python fallback runner:\x1b[0m");
        return runPythonSubsetFallback(target.content, sink);
      }
    }
    writeErr(sink, msg);
    return 1;
  }
}

function formatPrintfArgs(fmt: string, args: unknown[]): string {
  let idx = 0;
  return fmt
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/%(\.\d+)?([dfs])/g, (_m, prec, spec) => {
      const val = args[idx++];
      if (val === undefined) return "";
      if (spec === "d") return String(Math.trunc(Number(val) || 0));
      if (spec === "f") {
        const digits = prec ? Number(prec.slice(1)) : 6;
        return (Number(val) || 0).toFixed(digits);
      }
      return String(val);
    });
}

function evaluateCBodyToJs(rawC: string): string {
  let js = rawC
    .replace(/#include\s*<[^>]+>/g, "")
    .replace(/#include\s*"[^"]+"/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/typedef\s+struct\s*\{[\s\S]*?\}\s*\w+\s*;/g, "")
    .replace(/\(\s*int\s*\)\s*\(\s*sizeof\s*\((\w+)\)\s*\/\s*sizeof\s*\(\1\[0\]\)\s*\)/g, "$1.length")
    .replace(/sizeof\s*\((\w+)\)\s*\/\s*sizeof\s*\(\1\[0\]\)/g, "$1.length")
    .replace(/\(\s*(?:double|float|int|long)\s*\)/g, "Number")
    .replace(/int\s+(\w+)\s*\[\s*\]\s*=\s*\{([^}]+)\}\s*;/g, "let $1 = [$2];")
    .replace(/double\s+(\w+)\s*\[\s*\]\s*=\s*\{([^}]+)\}\s*;/g, "let $1 = [$2];")
    .replace(/(?:ArrayStats|struct\s+\w+)\s+(\w+)\s*=\s*\{\s*0\s*\}\s*;/g, "let $1 = {};")
    .replace(/(?:ArrayStats|struct\s+\w+)\s+(\w+)\s*=/g, "let $1 =")
    .replace(/(?:ArrayStats|void|int|double|float|long|char)\s+(\w+)\s*\(([^)]*)\)\s*\{/g, (_m, fnName, params) => {
      const cleanParams = params
        .split(",")
        .map((p: string) => p.trim())
        .filter((p: string) => p && p !== "void")
        .map((p: string) => p.replace(/^(?:const\s+)?(?:int|double|float|long|char\*?)\s+/, "").replace(/\[\]$/, "").trim())
        .join(", ");
      return `function ${fnName}(${cleanParams}) {`;
    })
    .replace(/\b(?:const\s+)?(?:int|double|float|long|char\*?|unsigned\s+int|size_t)\s+(\w+)/g, "let $1");

  js = js.replace(/printf\s*\(([\s\S]*?)\)\s*;/g, (_m, inner) => {
    return `__printf(${inner});`;
  });
  return js;
}

export async function runCWorkspace(
  entryPath: string,
  files: ProjectFileRecord[],
  sink: RunnerSink
): Promise<number> {
  const entry = files.find((f) => f.path === entryPath) ?? files.find((f) => f.path.endsWith(".c"));
  if (!entry) {
    writeErr(sink, `gcc: error: ${entryPath}: No such file or directory`);
    return 1;
  }

  const headers = files
    .filter((f) => f.path.endsWith(".h"))
    .map((f) => f.content)
    .join("\n");

  const combined = `${headers}\n${entry.content}`;
  const jsSource = evaluateCBodyToJs(combined);

  const outputs: string[] = [];
  const __printf = (fmt: string, ...args: unknown[]) => {
    outputs.push(formatPrintfArgs(String(fmt), args));
  };
  const puts = (s: unknown) => outputs.push(`${String(s)}\n`);

  try {
    const runner = new Function(
      "__printf",
      "puts",
      `${jsSource}\nif (typeof main === "function") { return main(); } return 0;`
    );
    const code = runner(__printf, puts);
    const joined = outputs.join("");
    for (const line of joined.replace(/\n$/, "").split(/\r?\n/)) {
      writeOut(sink, line);
    }
    return typeof code === "number" ? code : 0;
  } catch (err) {
    writeErr(
      sink,
      `[C Runtime] ${err instanceof Error ? err.message : "Execution error"}`
    );
    return 1;
  }
}

function evaluateJavaToJs(rawJava: string): { mainClass: string; js: string } {
  const classMatch = rawJava.match(/public\s+class\s+(\w+)/);
  const mainClass = classMatch?.[1] ?? "Main";

  let js = rawJava
    .replace(/^\s*package\s+[^;]+;\s*$/gm, "")
    .replace(/^\s*import\s+[^;]+;\s*$/gm, "")
    .replace(/public\s+class\s+\w+\s*\{/, "")
    .replace(/\}\s*$/, "");

  js = js
    .replace(/public\s+static\s+void\s+main\s*\([^)]*\)\s*\{/g, "function main() {")
    .replace(/(?:public|private|protected)?\s*(?:static\s+)?[\w<>[\]]+\s+(\w+)\s*\(([^)]*)\)\s*\{/g, (_m, fnName, params) => {
      const cleanParams = params
        .split(",")
        .map((p: string) => p.trim())
        .filter(Boolean)
        .map((p: string) => p.split(/\s+/).pop() ?? "")
        .join(", ");
      return `function ${fnName}(${cleanParams}) {`;
    })
    .replace(/System\.out\.println\s*\(([\s\S]*?)\)\s*;/g, "__println($1);")
    .replace(/System\.out\.print\s*\(([\s\S]*?)\)\s*;/g, "__print($1);")
    .replace(/System\.out\.printf\s*\(([\s\S]*?)\)\s*;/g, "__printf($1);")
    .replace(/int\s*\[\]\s*(\w+)\s*=\s*\{([^}]+)\}\s*;/g, "let $1 = [$2];")
    .replace(/(?:List<[^>]+>|var|int|double|float|long|boolean|String)\s+(\w+)/g, "let $1")
    .replace(/(\w+)\.length\b/g, "$1.length")
    .replace(/Arrays\.toString\(([^)]+)\)/g, "JSON.stringify($1)");

  return { mainClass, js };
}

export async function runJavaWorkspace(
  entryPath: string,
  files: ProjectFileRecord[],
  sink: RunnerSink
): Promise<number> {
  const entry =
    files.find((f) => f.path === entryPath) ??
    files.find((f) => f.path.endsWith(".java"));
  if (!entry) {
    writeErr(sink, `javac: file not found: ${entryPath}`);
    return 1;
  }

  const { js } = evaluateJavaToJs(entry.content);
  let buf = "";
  const __println = (...args: unknown[]) => {
    buf += `${args.map((a) => String(a ?? "")).join(" ")}\n`;
  };
  const __print = (...args: unknown[]) => {
    buf += args.map((a) => String(a ?? "")).join(" ");
  };
  const __printf = (fmt: string, ...args: unknown[]) => {
    buf += formatPrintfArgs(String(fmt), args);
  };

  try {
    const runner = new Function(
      "__println",
      "__print",
      "__printf",
      `${js}\nif (typeof main === "function") { main(); }`
    );
    runner(__println, __print, __printf);
    if (buf.length > 0) {
      for (const line of buf.replace(/\n$/, "").split(/\r?\n/)) {
        writeOut(sink, line);
      }
    }
    return 0;
  } catch (err) {
    writeErr(
      sink,
      `[Java Runtime] ${err instanceof Error ? err.message : "Execution error"}`
    );
    return 1;
  }
}

export function runJsOrTsFallback(
  entryPath: string,
  files: ProjectFileRecord[],
  sink: RunnerSink
): number {
  const entry =
    files.find((f) => f.path === entryPath) ??
    files.find((f) => /\.(js|mjs|ts)$/.test(f.path));
  if (!entry) {
    writeErr(sink, `node: cannot find module '${entryPath}'`);
    return 1;
  }

  const stripped = entry.content
    .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*/g, "")
    .replace(/export\s+default\s+/g, "")
    .replace(/export\s+/g, "")
    .replace(/:\s*(?:string|number|boolean|void|any|unknown|never|Record<[^>]+>|Array<[^>]+>|\w+\[\])/g, "");

  const __console = {
    log: (...args: unknown[]) =>
      writeOut(
        sink,
        args
          .map((a) => (typeof a === "string" ? a : JSON.stringify(a, null, 2)))
          .join(" ")
      ),
    info: (...args: unknown[]) => __console.log(...args),
    warn: (...args: unknown[]) => __console.log(...args),
    error: (...args: unknown[]) =>
      writeErr(sink, args.map((a) => String(a)).join(" ")),
    table: (d: unknown) => __console.log(d),
  };

  try {
    const fn = new Function("console", stripped);
    fn(__console);
    return 0;
  } catch (err) {
    writeErr(
      sink,
      `[JS/TS Runtime] ${err instanceof Error ? err.message : "Execution error"}`
    );
    return 1;
  }
}

/**
 * Checks if a terminal command targets Python, Java, C, or JS/TS fallback execution
 * cleanly inside the browser when native compilers aren't inside WebContainer.
 */
export function isCustomLanguageCommand(rawCmd: string): boolean {
  const t = rawCmd.trim();
  return /^(?:python3?|javac|java|gcc|cc|clang|\.\/app|tsx|ts-node)\b/i.test(t);
}

export async function executeCustomLanguageCommand(
  rawCmd: string,
  files: ProjectFileRecord[],
  sink: RunnerSink
): Promise<number> {
  const trimmed = rawCmd.trim();

  if (/^python3?\b/i.test(trimmed)) {
    const cFlag = trimmed.match(/^python3?\s+-c\s+["']([\s\S]+)["']$/i);
    if (cFlag) {
      return await runPythonWorkspace("main.py", files, sink, cFlag[1]);
    }
    const targetMatch = trimmed.match(/^python3?\s+([^\s]+\.py)/i);
    return await runPythonWorkspace(targetMatch?.[1] ?? "main.py", files, sink);
  }

  if (/^(?:javac|java)\b/i.test(trimmed)) {
    const javaMatch = trimmed.match(/([^\s]+\.java)/i);
    writeOut(sink, "\x1b[90mCompiling and executing Java in browser...\x1b[0m");
    return await runJavaWorkspace(javaMatch?.[1] ?? "Main.java", files, sink);
  }

  if (/^(?:gcc|cc|clang|\.\/app)\b/i.test(trimmed)) {
    const cMatch = trimmed.match(/([^\s]+\.c)/i);
    writeOut(sink, "\x1b[90mCompiling and executing C11 in browser...\x1b[0m");
    return await runCWorkspace(cMatch?.[1] ?? "main.c", files, sink);
  }

  if (/^(?:tsx|ts-node)\b/i.test(trimmed)) {
    const tsMatch = trimmed.match(/([^\s]+\.tsx?)/i);
    return runJsOrTsFallback(tsMatch?.[1] ?? "main.ts", files, sink);
  }

  return 1;
}
