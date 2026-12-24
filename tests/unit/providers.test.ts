import { describe, expect, it, vi } from "vitest";
import {
  executeCustomLanguageCommand,
  runJavaWorkspace,
} from "@/lib/browserRunners";
import { sanitizeInlineCompletion } from "@/lib/context";
import { completeLocalFim } from "@/lib/localFim";
import {
  isMidLineCursor,
  shouldStopFimStream,
  streamOllamaFim,
} from "@/lib/ollamaFim";
import { buildInstantPreviewHtml } from "@/lib/previewFallback";
import { DemoProvider } from "@/providers/demo";
import { formatFimFileHeader, parseInlineToolCalls } from "@/providers/ollama";

describe("providers and preview fallback", () => {
  it("parses ReAct <tool_call> blocks for local models without native tools", () => {
    const calls = parseInlineToolCalls(
      'I will inspect first.\n<tool_call>{"name":"read_file","arguments":{"path":"src/App.jsx"}}</tool_call>'
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].function.name).toBe("read_file");
    expect(calls[0].function.arguments).toEqual({ path: "src/App.jsx" });
  });

  it("DemoProvider runs multi-step tool loop and writes staged changes", async () => {
    const demo = new DemoProvider();
    const step1 = await demo.chatOnce({
      model: "sandbox-agent-v1",
      messages: [
        {
          role: "user",
          content:
            "Add dark mode toggle\nActive file (src/App.jsx):\n```jsx\nexport default function App() { const [c, setC] = useState(0); return (<main><h1>Hi</h1></main>); }\n```",
        },
      ],
    });
    expect(step1.message.tool_calls?.map((c) => c.function.name)).toEqual([
      "list_files",
      "read_file",
    ]);

    const step2 = await demo.chatOnce({
      model: "sandbox-agent-v1",
      messages: [
        { role: "user", content: "Add dark mode toggle" },
        {
          role: "tool",
          name: "read_file",
          content:
            'import { useState } from "react";\nexport default function App() {\n  return (<main><h1>Hi</h1></main>);\n}',
        },
      ],
    });
    expect(step2.message.tool_calls?.[0].function.name).toBe("write_file");
  });

  it("builds instant static HTML fallback preview", () => {
    const html = buildInstantPreviewHtml([
      {
        path: "src/App.jsx",
        content:
          'export default function App() { return (<main><h1>Hello</h1></main>); }',
      },
      { path: "src/index.css", content: "body { color: white; }" },
    ]);
    expect(html).toContain("Instant Preview");
    expect(html).toContain("body { color: white; }");
  });

  it("sanitizes FIM tokens and produces contextual inline completions", async () => {
    const cleaned = sanitizeInlineCompletion(
      "```tsx\nconst [open, setOpen] = useState(false);\n```",
      "const [open, setOpen] = ",
      ";"
    );
    expect(cleaned).toBe("useState(false)");

    const demo = new DemoProvider();
    const suggestion = await demo.completeFim({
      model: "sandbox-agent-v1",
      prefix: "const [dark, setDark] = ",
      suffix: ";",
    });
    expect(suggestion).toBe('useState("")');
  });

  it("produces language-aware FIM headers and inline suggestions across Python, Java, C, CSS, HTML, and SQL", async () => {
    expect(formatFimFileHeader("python", "main.py")).toBe(
      "# File: main.py (python)\n"
    );
    expect(formatFimFileHeader("html", "index.html")).toBe(
      "<!-- File: index.html (html) -->\n"
    );
    expect(formatFimFileHeader("css", "app.css")).toBe(
      "/* File: app.css (css) */\n"
    );
    expect(formatFimFileHeader("java", "Main.java")).toBe(
      "// File: Main.java (java)\n"
    );

    const demo = new DemoProvider();
    expect(
      await demo.completeFim({
        model: "sandbox-agent-v1",
        language: "python",
        prefix: "def compute(x)",
        suffix: "",
      })
    ).toContain("pass");

    expect(
      await demo.completeFim({
        model: "sandbox-agent-v1",
        language: "java",
        prefix: "        System.out.println(",
        suffix: "",
      })
    ).toBe('"Ready");');

    expect(
      await demo.completeFim({
        model: "sandbox-agent-v1",
        language: "c",
        prefix: "    printf(",
        suffix: "",
      })
    ).toContain("count");

    expect(
      await demo.completeFim({
        model: "sandbox-agent-v1",
        language: "css",
        prefix: ".box {\n  display:",
        suffix: "\n}",
      })
    ).toBe(" flex;");

    expect(
      await demo.completeFim({
        model: "sandbox-agent-v1",
        language: "sql",
        prefix: "SELECT",
        suffix: "",
      })
    ).toContain("FROM users");
  });

  it("renders Next.js App Router live preview and avoids auto-creating App.jsx for non-React prompts", async () => {
    const nextHtml = buildInstantPreviewHtml([
      {
        path: "app/page.tsx",
        content:
          '"use client";\nimport { useState } from "react";\nexport default function HomePage() { const [count, setCount] = useState(0); return (<main><h1>Next Live</h1><button onClick={() => setCount((c) => c + 1)}>{count}</button></main>); }',
      },
      { path: "app/globals.css", content: "body { background: #0a0a0a; }" },
    ]);
    expect(nextHtml).toContain("Next.js App Router");
    expect(nextHtml).toContain("app/page.tsx");

    const demo = new DemoProvider();
    const qStep1 = await demo.chatOnce({
      model: "sandbox-agent-v1",
      messages: [
        {
          role: "user",
          content:
            "Explain how main.py works\n\n--- Workspace Context ---\nProject files (2):\n- main.py\n- README.md\n\nActive file (main.py):\n```main.py\ndef add(a, b):\n    return a + b\n```",
        },
      ],
    });
    expect(qStep1.message.tool_calls?.[1].function.arguments).toEqual({
      path: "main.py",
    });

    const qStep2 = await demo.chatOnce({
      model: "sandbox-agent-v1",
      messages: [
        { role: "user", content: "Explain how main.py works" },
        {
          role: "tool",
          name: "read_file",
          content: "def add(a, b):\n    return a + b",
        },
      ],
    });
    expect(qStep2.message.tool_calls).toBeUndefined();
    expect(qStep2.message.content).toContain("main.py");
  });

  it("provides continuous partial-word and symbol-aware inline completions", () => {
    expect(
      completeLocalFim({
        language: "python",
        prefix: "def calculate_total(items):\n    return calc",
      })
    ).toBe("ulate_total");

    expect(
      completeLocalFim({
        language: "java",
        prefix: "System.out.",
      })
    ).toContain("println");
  });

  it("stops Ollama FIM streams early, strips reasoning tags, and falls back to /api/chat", async () => {
    expect(isMidLineCursor("const sum = ")).toBe(true);
    expect(isMidLineCursor("def calc(x):")).toBe(false);
    expect(shouldStopFimStream("<think>reasoning", true)).toBe(false);
    expect(shouldStopFimStream("a + b;\nconst next = 1", true)).toBe(true);
    expect(shouldStopFimStream("  return x\n\n", false)).toBe(true);

    expect(
      sanitizeInlineCompletion(
        "<think>thinking</think>const total = items.length;",
        "  cons",
        ""
      )
    ).toBe("t total = items.length;");

    // Balanced closing delimiter should NOT be stripped inside print(|)
    expect(
      sanitizeInlineCompletion("sum(items)", "print(", ")")
    ).toBe("sum(items)");

    // Mock /api/generate returning empty and /api/chat streaming NDJSON fallback
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ response: "", done: true }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          [
            JSON.stringify({ message: { content: "x + " }, done: false }),
            JSON.stringify({ message: { content: "y\nignored" }, done: false }),
          ].join("\n"),
          { status: 200 }
        )
      );

    try {
      const result = await streamOllamaFim({
        origin: "http://localhost:11434",
        model: "qwen2.5-coder:3b",
        prefix: "const sum = ",
        suffix: "",
        language: "typescript",
      });
      expect(result).toContain("x + y");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("compiles and runs Java Scanner programs with interactive stdin tokens", async () => {
    const javaSource = `
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {

        Scanner sc = new Scanner(System.in);

        int n, num;
        int evenSum = 0, oddSum = 0;

        System.out.print("Enter how many numbers: ");
        n = sc.nextInt();

        System.out.println("Enter the integers:");

        for (int i = 1; i <= n; i++) {
            num = sc.nextInt();

            if (num % 2 == 0) {
                evenSum = evenSum + num;
            } else {
                oddSum = oddSum + num;
            }
        }

        System.out.println("Sum of Even Numbers = " + evenSum);
        System.out.println("Sum of Odd Numbers = " + oddSum);

        sc.close();
    }
}
`;
    const files = [{ path: "Main.java", content: javaSource }];
    let compileOut = "";
    const compileCode = await executeCustomLanguageCommand("javac Main.java", files, {
      write: (chunk) => {
        compileOut += chunk;
      },
    });
    expect(compileOut).toContain("Compiled Main.java");
    expect(compileCode).toBe(0);

    const inputs = ["4", "10 15", "22", "7"];
    let runOut = "";
    const runCode = await runJavaWorkspace("Main.java", files, {
      write: (chunk) => {
        runOut += chunk;
      },
      readLine: async () => inputs.shift() ?? "",
    });
    expect(runCode).toBe(0);
    expect(runOut).toContain("Enter how many numbers: ");
    expect(runOut).toContain("Sum of Even Numbers = 32");
    expect(runOut).toContain("Sum of Odd Numbers = 22");
  });
});
