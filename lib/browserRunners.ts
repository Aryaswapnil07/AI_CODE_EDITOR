"use client";

import type { ProjectFileRecord } from "./fileTree";

export interface RunnerSink {
  write: (chunk: string) => void;
  onErrorLine?: (line: string) => void;
  readLine?: (promptText?: string) => Promise<string>;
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

function maskLiteralsAndStripComments(source: string): {
  masked: string;
  literals: string[];
} {
  const literals: string[] = [];
  let out = "";
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        i++;
      }
      i += 2;
      continue;
    }

    // Double-quoted or single-quoted literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let lit = quote;
      i++;
      while (i < source.length) {
        const c = source[i];
        lit += c;
        i++;
        if (c === "\\" && i < source.length) {
          lit += source[i];
          i++;
          continue;
        }
        if (c === quote) break;
      }
      const token = `__JSTR_${literals.length}__`;
      literals.push(lit);
      out += token;
      continue;
    }

    out += ch;
    i++;
  }

  return { masked: out, literals };
}

function unwrapJavaOuterClass(source: string): {
  mainClass: string;
  body: string;
} {
  const classMatch = source.match(/(?:public\s+|final\s+|abstract\s+)*class\s+(\w+)\s*(?:extends\s+\w+\s*)?(?:implements\s+[\w,\s]+\s*)?\{/);
  const mainClass = classMatch?.[1] ?? "Main";
  if (!classMatch || classMatch.index === undefined) {
    return { mainClass, body: source };
  }

  const openIdx = classMatch.index + classMatch[0].length - 1;
  let depth = 0;
  let closeIdx = -1;
  for (let i = openIdx; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) {
        closeIdx = i;
        break;
      }
    }
  }

  if (closeIdx === -1) {
    return {
      mainClass,
      body: source.slice(openIdx + 1),
    };
  }

  return {
    mainClass,
    body: source.slice(openIdx + 1, closeIdx),
  };
}

export function evaluateJavaToJs(rawJava: string): {
  mainClass: string;
  js: string;
} {
  const { masked, literals } = maskLiteralsAndStripComments(rawJava);

  const withoutPkg = masked
    .replace(/^\s*package\s+[^;]+;\s*$/gm, "")
    .replace(/^\s*import\s+[^;]+;\s*$/gm, "");

  const { mainClass, body } = unwrapJavaOuterClass(withoutPkg);

  const CONTROL_KEYWORDS = new Set([
    "if",
    "else",
    "for",
    "while",
    "switch",
    "catch",
    "return",
    "new",
    "throw",
    "case",
    "synchronized",
  ]);
  const helperMethods = new Set<string>();

  let js = body.replace(
    /public\s+static\s+void\s+main\s*\([^)]*\)\s*(?:throws\s+[\w,\s.]+\s*)?\{/g,
    "async function main() {"
  );

  js = js.replace(
    /(?:(?:public|private|protected)\s+)?(?:static\s+)?(?:final\s+)?([\w<>[\]]+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:throws\s+[\w,\s.]+\s*)?\{/g,
    (full, retType: string, fnName: string, params: string) => {
      if (
        CONTROL_KEYWORDS.has(retType) ||
        CONTROL_KEYWORDS.has(fnName) ||
        fnName === "main"
      ) {
        return full;
      }
      helperMethods.add(fnName);
      const cleanParams = params
        .split(",")
        .map((p: string) => p.trim())
        .filter(Boolean)
        .map((p: string) => p.replace(/\[\]$/, "").split(/\s+/).pop()?.replace(/\[\]$/, "") ?? "")
        .join(", ");
      return `async function ${fnName}(${cleanParams}) {`;
    }
  );

  js = js
    .replace(/System\.out\.println\s*\(([\s\S]*?)\)\s*;/g, "__println($1);")
    .replace(/System\.out\.print\s*\(([\s\S]*?)\)\s*;/g, "__print($1);")
    .replace(/System\.out\.printf\s*\(([\s\S]*?)\)\s*;/g, "__printf($1);")
    .replace(/System\.err\.println\s*\(([\s\S]*?)\)\s*;/g, "__println($1);")
    .replace(/System\.exit\s*\([^)]*\)\s*;/g, "return;")
    .replace(/new\s+Scanner\s*\([^)]*\)/g, "new __Scanner()")
    .replace(/new\s+ArrayList\s*(?:<[^>]*>)?\s*\(\s*\)/g, "new __JavaList()")
    .replace(/new\s+StringBuilder\s*\(([^)]*)\)/g, "new __StringBuilder($1)")
    .replace(
      /\b(\w+)\s*\.\s*(nextInt|nextLong|nextDouble|nextFloat|nextBoolean|nextLine|next|hasNextInt|hasNextDouble|hasNextLine|hasNext)\s*\(\s*\)/g,
      "(await $1.$2())"
    )
    .replace(
      /(?:final\s+)?(?:int|double|float|long|boolean|char|String)\s*\[\s*\]\s*(\w+)\s*=\s*\{([^}]+)\}\s*;/g,
      "let $1 = [$2];"
    )
    .replace(
      /(?:final\s+)?(?:int|long|double|float)\s*\[\s*\]\s*(\w+)\s*=\s*new\s+(?:int|long|double|float)\s*\[([^\]]+)\]\s*;/g,
      "let $1 = new Array($2).fill(0);"
    )
    .replace(
      /(?:final\s+)?boolean\s*\[\s*\]\s*(\w+)\s*=\s*new\s+boolean\s*\[([^\]]+)\]\s*;/g,
      "let $1 = new Array($2).fill(false);"
    )
    .replace(
      /(?:final\s+)?String\s*\[\s*\]\s*(\w+)\s*=\s*new\s+String\s*\[([^\]]+)\]\s*;/g,
      'let $1 = new Array($2).fill("");'
    )
    .replace(
      /(?:final\s+)?(?:Scanner|StringBuilder|String|boolean|double|float|long|int|char|byte|short|var|List<[^>]+>|ArrayList<[^>]+>)\s+([A-Za-z_]\w*)/g,
      "let $1"
    )
    .replace(/Arrays\.toString\(([^)]+)\)/g, "JSON.stringify($1)")
    .replace(/\.equals\s*\(([^)]+)\)/g, " === ($1)")
    .replace(/\.equalsIgnoreCase\s*\(([^)]+)\)/g, ".toLowerCase() === String($1).toLowerCase()")
    .replace(/\.charAt\s*\(([^)]+)\)/g, "[$1]")
    .replace(/\.length\s*\(\s*\)/g, ".length")
    .replace(/\.size\s*\(\s*\)/g, ".length");

  for (const fn of helperMethods) {
    const callRe = new RegExp(`(?<!async function )(?<!await )\\b${fn}\\s*\\(`, "g");
    js = js.replace(callRe, `await ${fn}(`);
  }

  js = js.replace(/__JSTR_(\d+)__/g, (_m, idxStr) => literals[Number(idxStr)] ?? '""');

  return { mainClass, js };
}

class __JavaList<T = unknown> extends Array<T> {
  add(val: T): boolean {
    this.push(val);
    return true;
  }
  get(idx: number): T {
    return this[idx];
  }
  set(idx: number, val: T): T {
    const prev = this[idx];
    this[idx] = val;
    return prev;
  }
  size(): number {
    return this.length;
  }
}

class __StringBuilder {
  private buf = "";
  constructor(initial = "") {
    this.buf = String(initial ?? "");
  }
  append(val: unknown): this {
    this.buf += String(val ?? "");
    return this;
  }
  toString(): string {
    return this.buf;
  }
}

function createJavaScannerClass(
  readLineFn: () => Promise<string>
) {
  return class __Scanner {
    private tokenQueue: string[] = [];
    private pendingRawLine: string | null = null;
    private closed = false;

    private async ensureTokens(): Promise<void> {
      if (this.closed) {
        throw new Error("IllegalStateException: Scanner closed");
      }
      while (this.tokenQueue.length === 0) {
        const line =
          this.pendingRawLine !== null
            ? this.pendingRawLine
            : await readLineFn();
        this.pendingRawLine = null;
        const parts = line.trim().split(/\s+/).filter(Boolean);
        if (parts.length > 0) {
          this.tokenQueue.push(...parts);
          return;
        }
      }
    }

    async next(): Promise<string> {
      await this.ensureTokens();
      return this.tokenQueue.shift() ?? "";
    }

    async nextLine(): Promise<string> {
      if (this.closed) {
        throw new Error("IllegalStateException: Scanner closed");
      }
      if (this.tokenQueue.length > 0) {
        const rest = this.tokenQueue.join(" ");
        this.tokenQueue = [];
        return rest;
      }
      return await readLineFn();
    }

    async nextInt(): Promise<number> {
      const tok = await this.next();
      const parsed = Number.parseInt(tok, 10);
      if (Number.isNaN(parsed)) {
        throw new Error(`InputMismatchException: expected int, got '${tok}'`);
      }
      return parsed;
    }

    async nextLong(): Promise<number> {
      return await this.nextInt();
    }

    async nextDouble(): Promise<number> {
      const tok = await this.next();
      const parsed = Number.parseFloat(tok);
      if (Number.isNaN(parsed)) {
        throw new Error(`InputMismatchException: expected double, got '${tok}'`);
      }
      return parsed;
    }

    async nextFloat(): Promise<number> {
      return await this.nextDouble();
    }

    async nextBoolean(): Promise<boolean> {
      const tok = (await this.next()).toLowerCase();
      if (tok === "true") return true;
      if (tok === "false") return false;
      throw new Error(`InputMismatchException: expected boolean, got '${tok}'`);
    }

    async hasNext(): Promise<boolean> {
      await this.ensureTokens();
      return this.tokenQueue.length > 0;
    }

    async hasNextInt(): Promise<boolean> {
      await this.ensureTokens();
      return /^-?\d+$/.test(this.tokenQueue[0] ?? "");
    }

    async hasNextDouble(): Promise<boolean> {
      await this.ensureTokens();
      return !Number.isNaN(Number(this.tokenQueue[0] ?? "NaN"));
    }

    async hasNextLine(): Promise<boolean> {
      return !this.closed;
    }

    close(): void {
      this.closed = true;
    }
  };
}

const AsyncFunction = Object.getPrototypeOf(async function () {})
  .constructor as new (...args: string[]) => (...fnArgs: unknown[]) => Promise<unknown>;

export function compileJavaWorkspace(
  entryPath: string,
  files: ProjectFileRecord[]
): { ok: true; mainClass: string; js: string } | { ok: false; error: string } {
  const entry =
    files.find((f) => f.path === entryPath) ??
    files.find((f) => f.path.toLowerCase() === entryPath.toLowerCase()) ??
    files.find((f) => f.path.endsWith(".java"));
  if (!entry) {
    return { ok: false, error: `javac: file not found: ${entryPath}` };
  }
  try {
    const { mainClass, js } = evaluateJavaToJs(entry.content);
    new AsyncFunction(
      "__println",
      "__print",
      "__printf",
      "__Scanner",
      "__JavaList",
      "__StringBuilder",
      "Integer",
      "Double",
      "Character",
      "Arrays",
      `${js}\nif (typeof main === "function") { await main(); }`
    );
    return { ok: true, mainClass, js };
  } catch (err) {
    return {
      ok: false,
      error: `${entry.path}: error: ${err instanceof Error ? err.message : "Compilation failed"}`,
    };
  }
}

export async function runJavaWorkspace(
  entryPath: string,
  files: ProjectFileRecord[],
  sink: RunnerSink
): Promise<number> {
  const compiled = compileJavaWorkspace(entryPath, files);
  if (!compiled.ok) {
    writeErr(sink, compiled.error);
    return 1;
  }

  let lastInlinePrompt = "Enter input:";
  const __println = (...args: unknown[]) => {
    const text = args.map((a) => String(a ?? "")).join(" ");
    lastInlinePrompt = text || "Enter input:";
    sink.write(`${text.replace(/\r?\n/g, "\r\n")}\r\n`);
  };
  const __print = (...args: unknown[]) => {
    const text = args.map((a) => String(a ?? "")).join(" ");
    if (text.trim()) lastInlinePrompt = text;
    sink.write(text.replace(/\r?\n/g, "\r\n"));
  };
  const __printf = (fmt: string, ...args: unknown[]) => {
    const text = formatPrintfArgs(String(fmt), args);
    if (text.trim()) lastInlinePrompt = text;
    sink.write(text.replace(/\r?\n/g, "\r\n"));
  };

  const readStdinLine = async (): Promise<string> => {
    if (sink.readLine) {
      return await sink.readLine(lastInlinePrompt);
    }
    if (typeof window !== "undefined" && typeof window.prompt === "function") {
      const val = window.prompt(lastInlinePrompt);
      if (val === null) {
        throw new Error("Input cancelled by user");
      }
      sink.write(`${val}\r\n`);
      return val;
    }
    throw new Error("No interactive stdin available for Scanner");
  };

  const __Scanner = createJavaScannerClass(readStdinLine);
  const IntegerShim = {
    parseInt: (s: string, radix = 10) => Number.parseInt(String(s).trim(), radix),
    valueOf: (s: string | number) => Number.parseInt(String(s).trim(), 10),
    toString: (n: number, radix = 10) => Math.trunc(n).toString(radix),
    MAX_VALUE: 2147483647,
    MIN_VALUE: -2147483648,
  };
  const DoubleShim = {
    parseDouble: (s: string) => Number.parseFloat(String(s).trim()),
    valueOf: (s: string | number) => Number.parseFloat(String(s).trim()),
  };
  const CharacterShim = {
    isDigit: (c: string) => /^\d$/.test(String(c)),
    isLetter: (c: string) => /^[a-zA-Z]$/.test(String(c)),
    isWhitespace: (c: string) => /^\s$/.test(String(c)),
    toLowerCase: (c: string) => String(c).toLowerCase(),
    toUpperCase: (c: string) => String(c).toUpperCase(),
  };
  const ArraysShim = {
    toString: (arr: unknown[]) => `[${(arr ?? []).join(", ")}]`,
    sort: (arr: number[]) => arr.sort((a, b) => Number(a) - Number(b)),
    fill: (arr: unknown[], val: unknown) => arr.fill(val),
  };

  try {
    const runner = new AsyncFunction(
      "__println",
      "__print",
      "__printf",
      "__Scanner",
      "__JavaList",
      "__StringBuilder",
      "Integer",
      "Double",
      "Character",
      "Arrays",
      `${compiled.js}\nif (typeof main === "function") { await main(); }`
    );
    await runner(
      __println,
      __print,
      __printf,
      __Scanner,
      __JavaList,
      __StringBuilder,
      IntegerShim,
      DoubleShim,
      CharacterShim,
      ArraysShim
    );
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
    const javaFileMatch = trimmed.match(/([^\s;&]+\.java)\b/i);
    const javaClassMatch = trimmed.match(/\bjava\s+(?:-cp\s+\S+\s+)?([A-Za-z_]\w*)\b/);
    const target =
      javaFileMatch?.[1] ??
      (javaClassMatch ? `${javaClassMatch[1]}.java` : "Main.java");

    const compileOnly =
      /^javac\b/i.test(trimmed) && !/(?:&&|;|\|\|)\s*java\b/i.test(trimmed);
    if (compileOnly) {
      const compiled = compileJavaWorkspace(target, files);
      if (!compiled.ok) {
        writeErr(sink, compiled.error);
        return 1;
      }
      writeOut(
        sink,
        `\x1b[32m✓ Compiled ${target} -> ${compiled.mainClass}.class\x1b[0m`
      );
      writeOut(
        sink,
        `\x1b[90mRun 'java ${compiled.mainClass}' or click Run File to execute.\x1b[0m`
      );
      return 0;
    }

    writeOut(sink, "\x1b[90mCompiling and executing Java in browser...\x1b[0m");
    return await runJavaWorkspace(target, files, sink);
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
