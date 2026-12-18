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

function extractTargetFileFromMessages(messages: ChatMessage[]): {
  path: string;
  content: string;
} {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const activeMatch = msg.content.match(
      /Active file \(([^)]+)\):\s*```[^\n]*\n([\s\S]*?)```/
    );
    if (activeMatch) {
      return { path: activeMatch[1].trim(), content: activeMatch[2] };
    }
  }
  const listMsg = messages.find((m) => m.name === "list_files");
  if (listMsg?.content) {
    const lines = listMsg.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const preferred =
      lines.find((l) => /\.(jsx|tsx|py|java|c|js|ts)$/.test(l)) ?? lines[0];
    if (preferred) return { path: preferred, content: "" };
  }
  return { path: "src/App.jsx", content: "" };
}

function buildUpdatedSnippet(
  path: string,
  original: string,
  userPrompt: string
): string {
  const lower = userPrompt.toLowerCase();

  if (path.endsWith(".jsx") || path.endsWith(".tsx")) {
    if (original && !original.includes("themeMode")) {
      const isTs = path.endsWith(".tsx");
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
          /<div className="shell">/,
          `<div className="shell" style={{ background: themeMode === "light" ? "#f8fafc" : undefined, color: themeMode === "light" ? "#0f172a" : undefined }}>`
        );
        updated = updated.replace(
          /(<\/h1>)/,
          `$1\n      <div style={{ marginBottom: "0.75rem" }}>\n        <button type="button" onClick={() => setThemeMode((m) => (m === "dark" ? "light" : "dark"))}>\n          Theme: {themeMode}\n        </button>\n      </div>`
        );
        if (updated !== original) return updated;
      }
    }

    if (original.trim()) {
      return `// Updated by AI (${userPrompt.slice(0, 48)})\n${original}`;
    }

    return `import { useState } from "react";

export default function App() {
  const [count, setCount] = useState(0);
  const [theme, setTheme] = useState("dark");

  return (
    <main className="card" style={{ background: theme === "light" ? "#f8fafc" : undefined, color: theme === "light" ? "#0f172a" : undefined }}>
      <h1 className="title">Updated Workspace</h1>
      <p className="subtitle">Generated for: ${userPrompt.replace(/`/g, "'").slice(0, 80)}</p>
      <div className="row">
        <button onClick={() => setCount((c) => c + 1)}>Count: {count}</button>
        <button onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>
          Theme: {theme}
        </button>
      </div>
    </main>
  );
}
`;
  }

  if (lower.includes("css") || path.endsWith(".css")) {
    return `${original}\n\n/* AI enhancement */\nbutton:active {\n  transform: scale(0.98);\n}\n`;
  }

  if (path.endsWith(".py")) {
    return `${original}\n# AI note: ${userPrompt.slice(0, 60)}\n`;
  }

  return `${original}\n// AI note: ${userPrompt.slice(0, 60)}\n`;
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
    const { path, content } = extractTargetFileFromMessages(options.messages);

    const updated = buildUpdatedSnippet(path, content, promptOnly);
    const lang = path.split(".").pop() || "jsx";

    const responseText = `Here is a proposed update for \`${path}\` based on your request ("${promptOnly.slice(0, 80)}"):\n\n\`\`\`${lang}:${path}\n${updated}\n\`\`\`\n\nClick **Apply 1 file** above to inspect the side-by-side diff before writing to the WebContainer.`;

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
        .trim() ?? "Improve the app";

    // Step 1: inspect files first
    if (toolMessages.length === 0) {
      const { path } = extractTargetFileFromMessages(options.messages);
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

    // Step 2: propose a concrete file write based on read_file output
    const hasWriteResult = toolMessages.some(
      (m) =>
        m.name === "write_file" ||
        m.content.includes("Staged diff for") ||
        m.content.includes("Wrote ")
    );

    if (!hasWriteResult) {
      const { path } = extractTargetFileFromMessages(options.messages);
      const readOutput =
        toolMessages.find((m) => m.name === "read_file")?.content ?? "";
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
    const { path } = extractTargetFileFromMessages(options.messages);
    return {
      message: {
        role: "assistant",
        content: `Completed sandbox inspection and staged an update to \`${path}\` for "${userPrompt}". Review the diff in the center pane and click **Accept** to apply it to the WebContainer and database.`,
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

    // Starter boilerplate when invoked on an empty file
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

    // Python inline completions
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

    // Java inline completions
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

    // C / C++ inline completions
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

    // CSS / SCSS inline completions
    if (lang === "css" || lang === "scss") {
      if (trimmed.endsWith("display:")) return " flex;";
      if (trimmed.endsWith("justify-content:")) return " center;";
      if (trimmed.endsWith("align-items:")) return " center;";
      if (trimmed.endsWith("border-radius:")) return " 0.5rem;";
      if (trimmed.startsWith("@media")) return " (min-width: 768px) {\n  \n}";
    }

    // HTML / XML inline completions
    if (lang === "html" || lang === "xml") {
      if (trimmed.endsWith("<button")) return ` type="button">Click</button>`;
      if (trimmed.endsWith("<div")) return ` class="container"></div>`;
      if (trimmed.endsWith("<input")) return ` type="text" placeholder="Enter value" />`;
    }

    // SQL inline completions
    if (lang === "sql") {
      if (trimmed.toUpperCase().startsWith("SELECT")) return " * FROM users WHERE id = 1;";
      if (trimmed.toUpperCase().startsWith("CREATE TABLE")) return " items (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);";
    }

    // JS / TS / React inline completions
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
