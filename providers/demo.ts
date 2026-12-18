import type {
  ChatMessage,
  ChatRequestOptions,
  FimRequestOptions,
  LLMProvider,
  ModelInfo,
} from "./types";

export const DEMO_MODELS: ModelInfo[] = [
  {
    id: "sandbox-agent-v1",
    name: "Sandbox AI (Offline Demo)",
    provider: "demo",
    supportsTools: true,
    supportsFim: true,
  },
];

const ENTRY_PRIORITY = [
  "app/page.tsx",
  "app/page.jsx",
  "src/app/page.tsx",
  "src/App.tsx",
  "src/App.jsx",
  "main.py",
  "Main.java",
  "main.c",
  "main.js",
  "server.js",
  "index.html",
];

function extractExplicitFileFromPrompt(
  prompt: string,
  knownFiles: string[]
): string | null {
  const pathMatches = prompt.match(
    /\b([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.(?:tsx|ts|jsx|js|mjs|py|java|c|h|cpp|css|html|json|md))\b/g
  );
  if (!pathMatches?.length) return null;

  for (const candidate of pathMatches) {
    const normalized = candidate.replace(/^\.\//, "");
    const existing = knownFiles.find(
      (f) => f === normalized || f.endsWith(`/${normalized}`)
    );
    if (existing) return existing;
    return normalized;
  }
  return null;
}

function collectKnownFilesFromMessages(messages: ChatMessage[]): string[] {
  const found = new Set<string>();
  for (const msg of messages) {
    if (msg.role === "tool" && msg.name === "list_files") {
      for (const line of msg.content.split(/\r?\n/)) {
        const clean = line.trim();
        if (clean) found.add(clean);
      }
    }
    const listMatch = msg.content.match(
      /Project files \(\d+\):\n([\s\S]*?)(?:\n\n|$)/
    );
    if (listMatch) {
      for (const line of listMatch[1].split(/\r?\n/)) {
        const clean = line.replace(/^-+\s*/, "").trim();
        if (clean) found.add(clean);
      }
    }
  }
  return Array.from(found);
}

function extractTargetFileFromMessages(
  messages: ChatMessage[],
  userPrompt?: string
): {
  path: string;
  content: string;
  knownFiles: string[];
} {
  const knownFiles = collectKnownFilesFromMessages(messages);

  if (userPrompt) {
    const explicit = extractExplicitFileFromPrompt(userPrompt, knownFiles);
    if (explicit) {
      const readMatch = messages.find(
        (m) => m.role === "tool" && m.name === "read_file"
      );
      return {
        path: explicit,
        content: readMatch?.content ?? "",
        knownFiles,
      };
    }
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const activeMatch = msg.content.match(
      /Active file \(([^)]+)\):\s*```[^\n]*\n([\s\S]*?)```/
    );
    if (activeMatch) {
      return {
        path: activeMatch[1].trim(),
        content: activeMatch[2],
        knownFiles,
      };
    }
  }

  if (knownFiles.length > 0) {
    for (const preferred of ENTRY_PRIORITY) {
      if (knownFiles.includes(preferred)) {
        return { path: preferred, content: "", knownFiles };
      }
    }
    const codeFile =
      knownFiles.find((f) => /\.(tsx|ts|jsx|js|py|java|c|html)$/.test(f)) ??
      knownFiles[0];
    return { path: codeFile, content: "", knownFiles };
  }

  return { path: "main.js", content: "", knownFiles };
}

function isQuestionOnlyPrompt(prompt: string): boolean {
  const lower = prompt.toLowerCase().trim();
  const hasActionVerb =
    /\b(add|create|build|make|implement|write|generate|refactor|update|change|modify|edit|fix|convert|style|design|replace|remove|delete|install)\b/.test(
      lower
    );
  const hasQuestionCue =
    lower.endsWith("?") ||
    /^(what|why|how|where|when|who|which|explain|describe|summarize|analyze|review|inspect|list|show|tell)\b/.test(
      lower
    );
  return hasQuestionCue && !hasActionVerb;
}

function summarizeFileForQuestion(
  path: string,
  content: string,
  userPrompt: string,
  knownFiles: string[]
): string {
  const lines = content ? content.split(/\r?\n/) : [];
  const exportsList =
    content.match(/export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/g) ??
    [];
  const pyDefs = content.match(/^\s*def\s+(\w+)\s*\(/gm) ?? [];
  const cFuncs =
    content.match(/^\s*(?:int|void|double|float|char\*?)\s+(\w+)\s*\(/gm) ?? [];
  const hooks = content.match(/\buse[A-Z]\w+/g) ?? [];

  const fileListNote =
    knownFiles.length > 0
      ? `\n\nWorkspace files inspected (${knownFiles.length}): ${knownFiles.slice(0, 12).map((f) => `\`${f}\``).join(", ")}.`
      : "";

  const symbols = [
    ...exportsList.map((s) => s.replace(/^export\s+(?:default\s+)?/, "")),
    ...pyDefs.map((s) => s.trim()),
    ...cFuncs.map((s) => s.trim()),
  ];

  const details: string[] = [];
  if (lines.length > 0) details.push(`${lines.length} lines`);
  if (symbols.length > 0) details.push(`definitions: \`${symbols.slice(0, 6).join("`, `")}\``);
  if (hooks.length > 0) {
    details.push(`React hooks: \`${Array.from(new Set(hooks)).join("`, `")}\``);
  }

  return `Analysis of \`${path}\` for "${userPrompt.slice(0, 100)}":\n\n- **Structure:** ${details.join(" · ") || "source file ready"}${fileListNote}\n- **Next step:** Ask me to add a feature, refactor functions, or fix errors if you want code changes staged.`;
}

function buildUpdatedSnippet(
  path: string,
  original: string,
  userPrompt: string
): string {
  const lower = userPrompt.toLowerCase();
  const isNextPage =
    path === "app/page.tsx" ||
    path === "app/page.jsx" ||
    path === "src/app/page.tsx" ||
    path === "pages/index.tsx";
  const isReact =
    path.endsWith(".jsx") || path.endsWith(".tsx") || isNextPage;

  if (isReact) {
    const isTs = path.endsWith(".tsx");
    if (lower.includes("calculator")) {
      return `${isNextPage ? '"use client";\n\n' : ""}import { useState } from "react";

export default function ${isNextPage ? "HomePage" : "App"}() {
  const [a, setA] = useState("12");
  const [b, setB] = useState("4");
  const [op, setOp] = useState${isTs ? '<"+" | "-" | "*" | "/">' : ""}("+");

  const numA = Number(a) || 0;
  const numB = Number(b) || 0;
  const result =
    op === "+" ? numA + numB : op === "-" ? numA - numB : op === "*" ? numA * numB : numB !== 0 ? numA / numB : "∞";

  return (
    <main className="card">
      <h1 className="title">Interactive Calculator</h1>
      <p className="subtitle">Result: {String(result)}</p>
      <div className="row">
        <input value={a} onChange={(e) => setA(e.target.value)} type="number" />
        <select value={op} onChange={(e) => setOp(e.target.value${isTs ? ' as "+" | "-" | "*" | "/"' : ""})}>
          <option value="+">+</option>
          <option value="-">-</option>
          <option value="*">*</option>
          <option value="/">/</option>
        </select>
        <input value={b} onChange={(e) => setB(e.target.value)} type="number" />
      </div>
    </main>
  );
}
`;
    }

    if (lower.includes("todo") || lower.includes("task")) {
      return `${isNextPage ? '"use client";\n\n' : ""}import { useState } from "react";

export default function ${isNextPage ? "HomePage" : "App"}() {
  const [items, setItems] = useState${isTs ? "<string[]>" : ""}(["Inspect workspace", "Ship live preview"]);
  const [draft, setDraft] = useState("");

  const addItem = () => {
    const clean = draft.trim();
    if (!clean) return;
    setItems((prev) => [...prev, clean]);
    setDraft("");
  };

  return (
    <main className="card">
      <h1 className="title">Task Checklist</h1>
      <div className="row">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="New task..." />
        <button type="button" onClick={addItem}>Add Task</button>
      </div>
      <ul>
        {items.map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    </main>
  );
}
`;
    }

    if (original && (lower.includes("dark") || lower.includes("theme")) && !original.includes("themeMode")) {
      const injectedState = isTs
        ? `  const [themeMode, setThemeMode] = useState<"dark" | "light">("dark");`
        : `  const [themeMode, setThemeMode] = useState("dark");`;

      if (original.includes("useState") && original.includes("return (")) {
        let updated = original.replace(
          /export default function (\w+)\(\)\s*\{/,
          `export default function $1() {\n${injectedState}`
        );
        updated = updated.replace(
          /<main([^>]*)>/,
          `<main$1 style={{ background: themeMode === "light" ? "#f8fafc" : undefined, color: themeMode === "light" ? "#0f172a" : undefined }}>`
        );
        updated = updated.replace(
          /(<\/h1>)/,
          `$1\n      <div style={{ marginBottom: "0.75rem" }}>\n        <button type="button" onClick={() => setThemeMode((m) => (m === "dark" ? "light" : "dark"))}>\n          Theme: {themeMode}\n        </button>\n      </div>`
        );
        if (updated !== original) return updated;
      }
    }

    if (original.trim()) {
      return `// Updated for request: ${userPrompt.slice(0, 72)}\n${original}`;
    }

    return `${isNextPage ? '"use client";\n\n' : ""}import { useState } from "react";

export default function ${isNextPage ? "HomePage" : "App"}() {
  const [count, setCount] = useState(0);

  return (
    <main className="card">
      <h1 className="title">${userPrompt.replace(/["`<>]/g, "").slice(0, 48) || "Workspace Component"}</h1>
      <p className="subtitle">Generated in ${path}</p>
      <div className="row">
        <button type="button" onClick={() => setCount((c) => c + 1)}>
          Count: {count}
        </button>
      </div>
    </main>
  );
}
`;
  }

  if (path.endsWith(".py")) {
    if (lower.includes("calculator")) {
      return `def calculate(a: float, b: float, op: str) -> float:\n    if op == "+":\n        return a + b\n    if op == "-":\n        return a - b\n    if op == "*":\n        return a * b\n    if op == "/" and b != 0:\n        return a / b\n    raise ValueError(f"Unsupported operation: {op}")\n\n\nif __name__ == "__main__":\n    for op in ["+", "-", "*", "/"]:\n        print(f"12 {op} 4 = {calculate(12, 4, op)}")\n`;
    }
    if (lower.includes("fibonacci")) {
      return `def fibonacci(n: int) -> list[int]:\n    seq = [0, 1]\n    while len(seq) < n:\n        seq.append(seq[-1] + seq[-2])\n    return seq[:n]\n\n\nif __name__ == "__main__":\n    print("Fibonacci(10):", fibonacci(10))\n`;
    }
    if (original.trim()) {
      return `${original.trimEnd()}\n\n# Added for: ${userPrompt.slice(0, 60)}\ndef run_task() -> None:\n    print("Executed: ${userPrompt.replace(/"/g, "'").slice(0, 48)}")\n`;
    }
    return `def main() -> None:\n    print("${userPrompt.replace(/"/g, "'").slice(0, 60)}")\n\n\nif __name__ == "__main__":\n    main()\n`;
  }

  if (path.endsWith(".java")) {
    const classMatch = original.match(/public\s+class\s+(\w+)/);
    const clsName = classMatch?.[1] || path.replace(/\.java$/, "").split("/").pop() || "Main";
    if (original.trim()) {
      return `${original.trimEnd()}\n// Updated for: ${userPrompt.slice(0, 60)}\n`;
    }
    return `public class ${clsName} {\n    public static void main(String[] args) {\n        System.out.println("${userPrompt.replace(/"/g, "'").slice(0, 60)}");\n    }\n}\n`;
  }

  if (path.endsWith(".c") || path.endsWith(".h")) {
    if (original.trim()) {
      return `${original.trimEnd()}\n/* Updated for: ${userPrompt.replace(/\*\//g, "").slice(0, 60)} */\n`;
    }
    return `#include <stdio.h>\n\nint main(void) {\n    printf("${userPrompt.replace(/"/g, "'").slice(0, 60)}\\n");\n    return 0;\n}\n`;
  }

  if (lower.includes("css") || path.endsWith(".css")) {
    return `${original}\n\n/* AI enhancement */\nbutton:active {\n  transform: scale(0.98);\n}\n`;
  }

  if (original.trim()) {
    return `${original.trimEnd()}\n// Updated for: ${userPrompt.slice(0, 60)}\n`;
  }

  return `// ${path}: ${userPrompt.slice(0, 60)}\nconsole.log("Ready");\n`;
}

export class DemoProvider implements LLMProvider {
  readonly id = "demo" as const;

  async listModels(): Promise<ModelInfo[]> {
    return DEMO_MODELS;
  }

  async streamChat(options: ChatRequestOptions): Promise<Response> {
    const lastUser =
      [...options.messages].reverse().find((m) => m.role === "user")?.content ??
      "";
    const promptOnly = lastUser.split("--- Workspace Context ---")[0].trim();
    const { path, content, knownFiles } = extractTargetFileFromMessages(
      options.messages,
      promptOnly
    );

    const responseText = isQuestionOnlyPrompt(promptOnly)
      ? summarizeFileForQuestion(path, content, promptOnly, knownFiles)
      : (() => {
          const updated = buildUpdatedSnippet(path, content, promptOnly);
          const lang = path.split(".").pop() || "txt";
          return `Here is a proposed update for \`${path}\` based on your request ("${promptOnly.slice(0, 80)}"):\n\n\`\`\`${lang}:${path}\n${updated}\n\`\`\`\n\nClick **Apply 1 file** above to inspect the side-by-side diff before writing to disk.`;
        })();

    const encoder = new TextEncoder();
    const chunks = responseText.match(/[\s\S]{1,18}/g) ?? [responseText];

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const token of chunks) {
          if (options.signal?.aborted) break;
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                message: { role: "assistant", content: token },
                done: false,
              }) + "\n"
            )
          );
          await new Promise((r) => setTimeout(r, 14));
        }
        controller.enqueue(encoder.encode(JSON.stringify({ done: true }) + "\n"));
        controller.close();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  }

  async chatOnce(
    options: ChatRequestOptions
  ): Promise<{ message: ChatMessage }> {
    const toolMessages = options.messages.filter((m) => m.role === "tool");
    const userPrompt =
      options.messages
        .find((m) => m.role === "user")
        ?.content.split("--- Workspace Context ---")[0]
        .trim() ?? "Improve the project";

    const { path, content, knownFiles } = extractTargetFileFromMessages(
      options.messages,
      userPrompt
    );

    // Step 1: inspect files first
    if (toolMessages.length === 0) {
      return {
        message: {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: "demo-call-1",
              type: "function",
              function: { name: "list_files", arguments: {} },
            },
            {
              id: "demo-call-2",
              type: "function",
              function: { name: "read_file", arguments: { path } },
            },
          ],
        },
      };
    }

    const readOutput =
      toolMessages.find((m) => m.name === "read_file")?.content ?? content;

    // Question / inspection prompts: answer from inspected files without modifying disk
    if (isQuestionOnlyPrompt(userPrompt)) {
      return {
        message: {
          role: "assistant",
          content: summarizeFileForQuestion(
            path,
            readOutput,
            userPrompt,
            knownFiles
          ),
        },
      };
    }

    // Step 2: propose a concrete file write based on read_file output and prompt intent
    const hasWriteResult = toolMessages.some(
      (m) =>
        m.name === "write_file" ||
        m.content.includes("Staged diff for") ||
        m.content.includes("Wrote ")
    );

    if (!hasWriteResult) {
      const nextContent = buildUpdatedSnippet(path, readOutput, userPrompt);

      return {
        message: {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: "demo-call-3",
              type: "function",
              function: {
                name: "write_file",
                arguments: {
                  path,
                  content: nextContent,
                },
              },
            },
          ],
        },
      };
    }

    // Step 3: summarize staged edit
    return {
      message: {
        role: "assistant",
        content: `Completed inspection and staged an update to \`${path}\` for "${userPrompt}". Review the diff in the center pane and click **Accept** to apply it.`,
      },
    };
  }

  async completeFim(options: FimRequestOptions): Promise<string> {
    const lang = (
      options.language ||
      options.filePath?.split(".").pop() ||
      ""
    ).toLowerCase();
    const linePrefix = options.prefix.split("\n").pop() ?? "";
    const trimmed = linePrefix.trimEnd();

    if (!options.prefix.trim()) {
      if (lang === "python" || lang === "py") {
        return `def main() -> None:\n    print("Hello from Python")\n\n\nif __name__ == "__main__":\n    main()`;
      }
      if (lang === "java") {
        return `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java");\n    }\n}`;
      }
      if (lang === "c" || lang === "h") {
        return `#include <stdio.h>\n\nint main(void) {\n    printf("Hello from C\\n");\n    return 0;\n}`;
      }
      if (lang === "cpp" || lang === "cc" || lang === "hpp") {
        return `#include <iostream>\n\nint main() {\n    std::cout << "Hello from C++" << std::endl;\n    return 0;\n}`;
      }
      if (lang === "javascript" || lang === "js" || lang === "mjs") {
        return `function main() {\n  console.log("Hello from JavaScript");\n}\n\nmain();`;
      }
      if (lang === "typescript" || lang === "ts") {
        return `function main(): void {\n  console.log("Hello from TypeScript");\n}\n\nmain();`;
      }
      if (lang === "html") {
        return `<!doctype html>\n<html lang="en">\n  <body>\n    <h1>Hello World</h1>\n  </body>\n</html>`;
      }
    }

    if (lang === "python" || lang === "py") {
      if (trimmed.startsWith("def ")) return trimmed.includes("(") ? ":\n    pass" : "(value):\n    return value";
      if (trimmed.startsWith("class ")) return ":\n    def __init__(self) -> None:\n        pass";
      if (trimmed.endsWith("print(")) return `f"Result: {value}")`;
      if (trimmed.startsWith("for ")) return " in items:\n    print(item)";
      if (trimmed.startsWith("while ")) return ":\n    break";
      if (trimmed.startsWith("if __name__")) return ` == "__main__":\n    main()`;
      if (trimmed.startsWith("if ")) return ":\n    pass";
      if (trimmed.startsWith("with open(")) return `"data.txt", "r", encoding="utf-8") as f:\n    content = f.read()`;
      if (trimmed === "try:") return "\n    pass\nexcept Exception as exc:\n    print(exc)";
      if (trimmed === "return") return " None";
      if (trimmed.startsWith("import ")) return "json";
      if (trimmed.startsWith("from ")) return "typing import Any";
    }

    if (lang === "java") {
      if (trimmed.endsWith("System.out.println(")) return `"Ready");`;
      if (trimmed.endsWith("System.out.print(")) return `"Value: ");`;
      if (trimmed.startsWith("public static void main")) return "(String[] args) {\n        \n    }";
      if (trimmed.startsWith("public static")) return " void run() {\n        \n    }";
      if (trimmed.startsWith("public class ")) return " {\n    public static void main(String[] args) {\n        \n    }\n}";
      if (trimmed.startsWith("for (")) return "int i = 0; i < items.size(); i++) {\n            \n        }";
      if (trimmed.startsWith("if (")) return "condition) {\n            \n        }";
      if (trimmed === "try {") return "\n            \n        } catch (Exception e) {\n            e.printStackTrace();\n        }";
      if (trimmed.startsWith("import java.")) return "util.List;";
    }

    if (lang === "c" || lang === "cpp" || lang === "cc" || lang === "h" || lang === "hpp") {
      if (trimmed === "#include") return " <stdio.h>";
      if (trimmed.startsWith("#include <")) return "stdio.h>";
      if (trimmed.endsWith("printf(")) return `"%d\\n", count);`;
      if (trimmed.endsWith("scanf(")) return `"%d", &value);`;
      if (trimmed.endsWith("std::cout <<")) return ` "Ready" << std::endl;`;
      if (trimmed.startsWith("int main(")) return "void) {\n    \n    return 0;\n}";
      if (trimmed.startsWith("for (")) return "int i = 0; i < n; i++) {\n        \n    }";
      if (trimmed.startsWith("while (")) return "i < n) {\n        i++;\n    }";
      if (trimmed.startsWith("if (")) return "ptr == NULL) {\n        return 1;\n    }";
      if (trimmed.startsWith("typedef struct")) return " {\n    int value;\n} Node;";
      if (trimmed === "return") return " 0;";
    }

    if (lang === "css" || lang === "scss") {
      if (trimmed.endsWith("display:")) return " flex;";
      if (trimmed.endsWith("justify-content:")) return " center;";
      if (trimmed.endsWith("align-items:")) return " center;";
      if (trimmed.endsWith("border-radius:")) return " 0.5rem;";
      if (trimmed.startsWith("@media")) return " (min-width: 768px) {\n  \n}";
    }

    if (lang === "html" || lang === "xml") {
      if (trimmed.endsWith("<button")) return ` type="button">Click</button>`;
      if (trimmed.endsWith("<div")) return ` class="container"></div>`;
      if (trimmed.endsWith("<input")) return ` type="text" placeholder="Enter value" />`;
    }

    if (lang === "sql") {
      if (trimmed.toUpperCase().startsWith("SELECT")) return " * FROM users WHERE id = 1;";
      if (trimmed.toUpperCase().startsWith("CREATE TABLE")) return " items (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);";
    }

    if (/useState\s*\($/.test(trimmed)) return `false)`;
    if (/const\s+\[\w+,\s*set\w+\]\s*=\s*$/.test(trimmed)) {
      return `useState("")`;
    }
    if (/useEffect\s*\(\s*$/.test(trimmed)) {
      return `() => {\n    \n  }, [])`;
    }
    if (/console\.log\s*\($/.test(trimmed)) return `"debug:", value)`;
    if (/onClick=\{?$/.test(trimmed)) {
      return trimmed.endsWith("{") ? `() => {}}` : `{() => {}}`;
    }
    if (/className="?$/.test(trimmed)) {
      return trimmed.endsWith('"') ? `card"` : `"card"`;
    }
    if (trimmed.endsWith("=>")) return " {\n    \n  }";
    if (trimmed.endsWith("const")) return " item = ";
    if (trimmed.endsWith("function")) return " handleAction() {\n  \n}";
    if (trimmed.endsWith("async function")) return " runTask() {\n  \n}";
    if (trimmed.endsWith("return (")) return "\n    <section className=\"card\">\n      \n    </section>\n  ";
    if (trimmed.endsWith("import")) return ` { useState } from "react";`;
    if (trimmed.endsWith("fetch(")) return `"/api/health")`;
    return "";
  }
}
