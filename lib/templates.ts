export interface ProjectFileSeed {
  path: string;
  content: string;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  badge: string;
  entryFile: string;
  files: ProjectFileSeed[];
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "react-vite",
    name: "React + Vite",
    description:
      "Fast React 18 SPA with Vite HMR, interactive state, and zero-config preview.",
    badge: "JSX",
    entryFile: "src/App.jsx",
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          {
            name: "aether-react-vite",
            private: true,
            version: "0.1.0",
            type: "module",
            scripts: {
              dev: "vite",
              build: "vite build",
              preview: "vite preview",
            },
            dependencies: {
              react: "^18.3.1",
              "react-dom": "^18.3.1",
            },
            devDependencies: {
              "@vitejs/plugin-react": "^4.3.4",
              vite: "^5.4.11",
            },
          },
          null,
          2
        ),
      },
      {
        path: "vite.config.js",
        content: `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
  },
});
`,
      },
      {
        path: "index.html",
        content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React + Vite Sandbox</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
      },
      {
        path: "src/main.jsx",
        content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
      },
      {
        path: "src/index.css",
        content: `:root {
  color-scheme: dark;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  background-color: #0d1117;
  color: #e6edf3;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem;
}

.card {
  width: min(560px, 100%);
  background: #131922;
  border: 1px solid #263042;
  border-radius: 14px;
  padding: 2rem;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
}

.title {
  margin: 0 0 0.5rem;
  font-size: 1.5rem;
  font-weight: 600;
}

.subtitle {
  margin: 0 0 1.5rem;
  color: #8b98ad;
  line-height: 1.5;
}

.row {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  flex-wrap: wrap;
}

button {
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: 8px;
  padding: 0.625rem 1rem;
  font-weight: 500;
  cursor: pointer;
}

button:hover {
  background: #2563eb;
}

.badge {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
  padding: 0.25rem 0.6rem;
  border-radius: 6px;
  background: #1b2330;
  border: 1px solid #263042;
  color: #93c5fd;
}
`,
      },
      {
        path: "src/App.jsx",
        content: `import { useState } from "react";

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <main className="card">
      <h1 className="title">Browser WebContainer Ready</h1>
      <p className="subtitle">
        Edit <code>src/App.jsx</code> or ask the AI assistant to add components,
        and watch hot module replacement update this preview instantaneously.
      </p>
      <div className="row">
        <button onClick={() => setCount((c) => c + 1)}>
          Count is {count}
        </button>
        <span className="badge">Vite HMR active</span>
      </div>
    </main>
  );
}
`,
      },
    ],
  },
  {
    id: "typescript-vite",
    name: "React + TypeScript",
    description:
      "Strictly typed React + TypeScript workspace with Vite and modular components.",
    badge: "TSX",
    entryFile: "src/App.tsx",
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          {
            name: "aether-react-ts",
            private: true,
            version: "0.1.0",
            type: "module",
            scripts: {
              dev: "vite",
              build: "tsc --noEmit && vite build",
              preview: "vite preview",
            },
            dependencies: {
              react: "^18.3.1",
              "react-dom": "^18.3.1",
            },
            devDependencies: {
              "@types/react": "^18.3.12",
              "@types/react-dom": "^18.3.1",
              "@vitejs/plugin-react": "^4.3.4",
              typescript: "^5.6.3",
              vite: "^5.4.11",
            },
          },
          null,
          2
        ),
      },
      {
        path: "tsconfig.json",
        content: JSON.stringify(
          {
            compilerOptions: {
              target: "ES2020",
              useDefineForClassFields: true,
              lib: ["ES2020", "DOM", "DOM.Iterable"],
              module: "ESNext",
              skipLibCheck: true,
              moduleResolution: "bundler",
              allowImportingTsExtensions: true,
              isolatedModules: true,
              noEmit: true,
              jsx: "react-jsx",
              strict: true,
            },
            include: ["src"],
          },
          null,
          2
        ),
      },
      {
        path: "vite.config.ts",
        content: `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
});
`,
      },
      {
        path: "index.html",
        content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React + TypeScript Sandbox</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
      },
      {
        path: "src/main.tsx",
        content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
      },
      {
        path: "src/styles.css",
        content: `body {
  margin: 0;
  font-family: Inter, system-ui, sans-serif;
  background: #0d1117;
  color: #e6edf3;
  padding: 2rem;
}

.shell {
  max-width: 640px;
  margin: 2rem auto;
  padding: 1.75rem;
  border-radius: 12px;
  background: #131922;
  border: 1px solid #263042;
}

.task-list {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
  padding: 0;
  list-style: none;
}

.task-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.65rem 0.9rem;
  border-radius: 8px;
  background: #1b2330;
  border: 1px solid #263042;
}

input {
  flex: 1;
  background: #0d1117;
  border: 1px solid #263042;
  color: #e6edf3;
  padding: 0.55rem 0.75rem;
  border-radius: 8px;
}

button {
  background: #3b82f6;
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 0.55rem 0.9rem;
  cursor: pointer;
}
`,
      },
      {
        path: "src/App.tsx",
        content: `import { useState, FormEvent } from "react";

interface Task {
  id: number;
  title: string;
  done: boolean;
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([
    { id: 1, title: "Inspect generated TypeScript workspace", done: true },
    { id: 2, title: "Try Cmd+K inline edit or Agent mode", done: false },
  ]);
  const [draft, setDraft] = useState("");

  function addTask(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    setTasks((prev) => [
      ...prev,
      { id: Date.now(), title: draft.trim(), done: false },
    ]);
    setDraft("");
  }

  return (
    <div className="shell">
      <h1>TypeScript Task Tracker</h1>
      <form onSubmit={addTask} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a milestone..."
        />
        <button type="submit">Add</button>
      </form>
      <ul className="task-list">
        {tasks.map((task) => (
          <li key={task.id} className="task-item">
            <label style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={task.done}
                onChange={() =>
                  setTasks((prev) =>
                    prev.map((t) =>
                      t.id === task.id ? { ...t, done: !t.done } : t
                    )
                  )
                }
              />
              <span
                style={{
                  textDecoration: task.done ? "line-through" : "none",
                  opacity: task.done ? 0.6 : 1,
                }}
              >
                {task.title}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
`,
      },
    ],
  },
  {
    id: "node-http",
    name: "Node.js API Server",
    description:
      "Zero-dependency Node.js HTTP + JSON API server with built-in interactive test console.",
    badge: "NODE",
    entryFile: "server.js",
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          {
            name: "aether-node-api",
            private: true,
            version: "0.1.0",
            type: "module",
            scripts: {
              dev: "node --watch server.js",
              start: "node server.js",
            },
          },
          null,
          2
        ),
      },
      {
        path: "server.js",
        content: `import http from "node:http";

const items = [
  { id: 1, name: "WebContainer Runtime", status: "online" },
  { id: 2, name: "Ollama Local Proxy", status: "ready" },
];

const html = \`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Node API Sandbox</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0d1117; color: #e6edf3; padding: 2rem; }
      pre { background: #131922; border: 1px solid #263042; padding: 1rem; border-radius: 8px; }
      button { background: #3b82f6; color: #fff; border: 0; border-radius: 6px; padding: 0.5rem 0.9rem; cursor: pointer; }
    </style>
  </head>
  <body>
    <h1>Node.js HTTP Server</h1>
    <button onclick="load()">GET /api/items</button>
    <pre id="out">Click the button to fetch /api/items</pre>
    <script>
      async function load() {
        const res = await fetch('/api/items');
        document.getElementById('out').textContent = JSON.stringify(await res.json(), null, 2);
      }
      load();
    </script>
  </body>
</html>\`;

const server = http.createServer((req, res) => {
  if (req.url === "/api/items" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ items, timestamp: new Date().toISOString() }));
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
});

const port = Number(process.env.PORT || 3001);
server.listen(port, () => {
  console.log(\`Node API listening on http://localhost:\${port}\`);
});
`,
      },
    ],
  },
  {
    id: "javascript",
    name: "JavaScript",
    description:
      "Modern ES module JavaScript workspace that runs directly on Node.js inside WebContainer or in the instant sandbox console.",
    badge: "JS",
    entryFile: "main.js",
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          {
            name: "aether-javascript",
            private: true,
            version: "0.1.0",
            type: "module",
            scripts: {
              dev: "node main.js",
              start: "node main.js",
            },
          },
          null,
          2
        ),
      },
      {
        path: "main.js",
        content: `// JavaScript (ES Module) Playground
// Click "Run Project" to execute inside WebContainer Node.js,
// or press Alt+\\ while typing for AI inline suggestions.

function fibonacci(n) {
  const seq = [0, 1];
  for (let i = 2; i < n; i++) {
    seq.push(seq[i - 1] + seq[i - 2]);
  }
  return seq.slice(0, n);
}

const tasks = [
  { title: "Parse AST", durationMs: 14, done: true },
  { title: "Bundle Modules", durationMs: 38, done: true },
  { title: "Run Checks", durationMs: 22, done: false },
];

const totalMs = tasks.reduce((sum, item) => sum + item.durationMs, 0);

console.log("Fibonacci(8):", fibonacci(8).join(", "));
console.log("Total pipeline time:", totalMs, "ms");
console.table(tasks);
`,
      },
    ],
  },
  {
    id: "python",
    name: "Python",
    description:
      "Python 3 programming workspace with data structures, classes, type hints, and AI inline coding completions.",
    badge: "PY",
    entryFile: "main.py",
    files: [
      {
        path: "main.py",
        content: `from utils import summarize_scores


class TaskQueue:
    def __init__(self, name: str) -> None:
        self.name = name
        self.items: list[str] = []

    def add(self, task: str) -> None:
        self.items.append(task)

    def summary(self) -> str:
        return f"Queue({self.name}): {len(self.items)} item(s)"


def main() -> None:
    queue = TaskQueue("aether-jobs")
    queue.add("lint-source")
    queue.add("run-unit-tests")

    scores = [92, 87, 96, 78, 99]
    stats = summarize_scores(scores)

    print(queue.summary())
    print("Score stats:", stats)


if __name__ == "__main__":
    main()
`,
      },
      {
        path: "utils.py",
        content: `def summarize_scores(values: list[int]) -> dict[str, float]:
    if not values:
        return {"count": 0, "min": 0, "max": 0, "avg": 0.0}
    return {
        "count": len(values),
        "min": min(values),
        "max": max(values),
        "avg": round(sum(values) / len(values), 2),
    }
`,
      },
      {
        path: "README.md",
        content: `# Python Workspace

Edit \`main.py\` and \`utils.py\` with Monaco Python syntax highlighting, \`Alt+\\\` inline AI suggestions, and \`Ctrl/Cmd+K\` AI diff edits.

Run locally with:

\`\`\`bash
python3 main.py
\`\`\`
`,
      },
    ],
  },
  {
    id: "java",
    name: "Java",
    description:
      "Object-oriented Java 17+ starter with Main class, streams, helper records, and Monaco Java syntax highlighting.",
    badge: "JAVA",
    entryFile: "Main.java",
    files: [
      {
        path: "Main.java",
        content: `import java.util.List;

public class Main {
    record Task(String title, int minutes, boolean completed) {}

    public static void main(String[] args) {
        List<Task> tasks = List.of(
            new Task("Compile sources", 2, true),
            new Task("Run test suite", 5, true),
            new Task("Package release", 3, false)
        );

        int totalMinutes = tasks.stream()
            .mapToInt(Task::minutes)
            .sum();

        long doneCount = tasks.stream()
            .filter(Task::completed)
            .count();

        System.out.println("Completed " + doneCount + "/" + tasks.size() + " tasks");
        System.out.println("Estimated total time: " + totalMinutes + " min");
    }
}
`,
      },
      {
        path: "README.md",
        content: `# Java Workspace

Edit \`Main.java\` with Java syntax highlighting, \`Alt+\\\` inline AI suggestions, and \`Ctrl/Cmd+K\` diff refactoring.

Compile and run locally with JDK 17+:

\`\`\`bash
javac Main.java && java Main
\`\`\`
`,
      },
    ],
  },
  {
    id: "c",
    name: "C Programming",
    description:
      "Systems C programming workspace with structs, pointers, header files, and C syntax highlighting + AI autocomplete.",
    badge: "C",
    entryFile: "main.c",
    files: [
      {
        path: "utils.h",
        content: `#ifndef UTILS_H
#define UTILS_H

typedef struct {
    int min;
    int max;
    double average;
} ArrayStats;

ArrayStats compute_stats(const int *arr, int length);

#endif
`,
      },
      {
        path: "main.c",
        content: `#include <stdio.h>
#include "utils.h"

ArrayStats compute_stats(const int *arr, int length) {
    ArrayStats stats = {0, 0, 0.0};
    if (length <= 0 || arr == NULL) {
        return stats;
    }

    int sum = arr[0];
    stats.min = arr[0];
    stats.max = arr[0];

    for (int i = 1; i < length; i++) {
        if (arr[i] < stats.min) stats.min = arr[i];
        if (arr[i] > stats.max) stats.max = arr[i];
        sum += arr[i];
    }

    stats.average = (double)sum / length;
    return stats;
}

int main(void) {
    int numbers[] = {14, 29, 7, 42, 18, 35};
    int count = (int)(sizeof(numbers) / sizeof(numbers[0]));

    ArrayStats result = compute_stats(numbers, count);
    printf("Count: %d\\n", count);
    printf("Min: %d, Max: %d, Avg: %.2f\\n", result.min, result.max, result.average);

    return 0;
}
`,
      },
      {
        path: "README.md",
        content: `# C Programming Workspace

Edit \`main.c\` and \`utils.h\` with C syntax highlighting, \`Alt+\\\` inline AI suggestions, and \`Ctrl/Cmd+K\` diff refactoring.

Compile and run locally with GCC or Clang:

\`\`\`bash
gcc -Wall -Wextra -std=c11 main.c -o app && ./app
\`\`\`
`,
      },
    ],
  },
  {
    id: "nextjs",
    name: "Next.js App Router",
    description:
      "Full-stack Next.js App Router workspace with TypeScript, styling, and live React preview.",
    badge: "NEXT",
    entryFile: "app/page.tsx",
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          {
            name: "aether-nextjs-app",
            private: true,
            version: "0.1.0",
            scripts: {
              dev: "next dev",
              build: "next build",
              start: "next start",
            },
            dependencies: {
              next: "^15.1.0",
              react: "^19.0.0",
              "react-dom": "^19.0.0",
            },
            devDependencies: {
              "@types/node": "^22.0.0",
              "@types/react": "^19.0.0",
              typescript: "^5.7.0",
            },
          },
          null,
          2
        ),
      },
      {
        path: "next.config.mjs",
        content: `/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
`,
      },
      {
        path: "app/layout.tsx",
        content: `import "./globals.css";

export const metadata = {
  title: "Next.js App",
  description: "Built inside AetherCode",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
      },
      {
        path: "app/globals.css",
        content: `* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  background: #0a0a0a;
  color: #ffffff;
  display: grid;
  place-items: center;
  padding: 2rem;
}

.card {
  width: min(600px, 100%);
  background: #121212;
  border: 1px solid #262626;
  border-radius: 16px;
  padding: 2rem;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}

.pill {
  display: inline-block;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  color: #ff8a3d;
  background: rgba(255, 107, 0, 0.14);
  border: 1px solid rgba(255, 107, 0, 0.45);
  border-radius: 999px;
  padding: 4px 10px;
  margin-bottom: 1rem;
}

.title {
  margin: 0 0 0.5rem;
  font-size: 1.6rem;
  font-weight: 700;
}

.subtitle {
  margin: 0 0 1.5rem;
  color: #b3b3b3;
  line-height: 1.55;
}

.row {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
}

button {
  background: #ff6b00;
  color: #050505;
  border: none;
  border-radius: 8px;
  padding: 0.625rem 1.1rem;
  font-weight: 600;
  cursor: pointer;
}
`,
      },
      {
        path: "app/page.tsx",
        content: `"use client";

import { useState } from "react";

export default function HomePage() {
  const [count, setCount] = useState(0);

  return (
    <main className="card">
      <span className="pill">Next.js App Router</span>
      <h1 className="title">Hello from Next.js</h1>
      <p className="subtitle">
        Edit <code>app/page.tsx</code> to customize routes, UI components, and interactive state with live preview.
      </p>
      <div className="row">
        <button type="button" onClick={() => setCount((c) => c + 1)}>
          Clicks: {count}
        </button>
      </div>
    </main>
  );
}
`,
      },
    ],
  },
];

export function isSupportedTemplateId(id: string): boolean {
  return PROJECT_TEMPLATES.some((t) => t.id === id);
}

export function getTemplateById(id: string): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? PROJECT_TEMPLATES[0];
}
