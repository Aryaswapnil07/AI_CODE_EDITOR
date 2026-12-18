import type { ProjectFileRecord } from "./fileTree";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function findWebComponentEntry(
  byPath: Map<string, string>
): { path: string; content: string; stackLabel: string } | null {
  const candidates: Array<{ path: string; stackLabel: string }> = [
    { path: "app/page.tsx", stackLabel: "Next.js App Router" },
    { path: "app/page.jsx", stackLabel: "Next.js App Router" },
    { path: "src/app/page.tsx", stackLabel: "Next.js App Router" },
    { path: "src/app/page.jsx", stackLabel: "Next.js App Router" },
    { path: "pages/index.tsx", stackLabel: "Next.js Pages" },
    { path: "pages/index.jsx", stackLabel: "Next.js Pages" },
    { path: "src/App.tsx", stackLabel: "React + TypeScript" },
    { path: "src/App.jsx", stackLabel: "React + Vite" },
  ];

  for (const c of candidates) {
    const content = byPath.get(c.path);
    if (content !== undefined) {
      return { path: c.path, content, stackLabel: c.stackLabel };
    }
  }
  return null;
}

/**
 * Builds an instant standalone HTML srcDoc preview from project files when
 * WebContainers are paused or unavailable, supporting React (JSX/TSX),
 * Next.js (App/Pages Router), HTML/CSS/JS, Node HTTP templates, and
 * source/CLI run cards for Python, Java, and C workspaces.
 */
export function buildInstantPreviewHtml(files: ProjectFileRecord[]): string {
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  const cssBlocks = files
    .filter((f) => f.path.endsWith(".css"))
    .map((f) => `<style data-path="${escapeHtml(f.path)}">\n${f.content}\n</style>`)
    .join("\n");

  if (byPath.has("server.js") && !byPath.has("index.html")) {
    const serverSrc = byPath.get("server.js") ?? "";
    const htmlMatch = serverSrc.match(/const html = `([\s\S]*?)`;/);
    if (htmlMatch) {
      return htmlMatch[1].replace(
        "fetch('/api/items')",
        "Promise.resolve({ json: async () => ({ items: [{ id: 1, name: 'Instant Preview Mode', status: 'static' }] }) })"
      );
    }
  }

  if (byPath.has("main.js") && !byPath.has("index.html")) {
    const jsSource = (byPath.get("main.js") ?? "").replace(
      /<\/script>/gi,
      "<\\/script>"
    );
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>JavaScript Sandbox Console</title>
    <style>
      body { font-family: ui-monospace, Menlo, Consolas, monospace; background: #0a0a0a; color: #ffffff; margin: 0; padding: 1.25rem; }
      .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #262626; padding-bottom: 0.75rem; margin-bottom: 1rem; font-size: 12px; color: #b3b3b3; }
      .badge { background: rgba(255,107,0,0.16); color: #ff8a3d; border: 1px solid rgba(255,107,0,0.45); border-radius: 999px; padding: 2px 8px; font-size: 11px; }
      .line { padding: 0.35rem 0.5rem; border-radius: 6px; margin-bottom: 0.35rem; background: #121212; border: 1px solid #262626; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
      .err { border-color: rgba(239,68,68,0.5); color: #fca5a5; }
    </style>
  </head>
  <body>
    <div class="header">
      <span>main.js — Sandbox Output</span>
      <span class="badge">JavaScript Console</span>
    </div>
    <div id="console-out"></div>
    <script>
      (function () {
        var out = document.getElementById("console-out");
        function push(kind, args) {
          var el = document.createElement("div");
          el.className = "line" + (kind === "error" ? " err" : "");
          el.textContent = Array.prototype.map.call(args, function (item) {
            if (typeof item === "string") return item;
            try { return JSON.stringify(item, null, 2); } catch (e) { return String(item); }
          }).join(" ");
          out.appendChild(el);
        }
        console.log = function () { push("log", arguments); };
        console.info = function () { push("log", arguments); };
        console.warn = function () { push("log", arguments); };
        console.error = function () { push("error", arguments); };
        console.table = function (data) { push("log", [data]); };
        window.addEventListener("error", function (ev) { push("error", [ev.message]); });
      })();
    </script>
    <script type="module">
${jsSource}
    </script>
  </body>
</html>`;
  }

  const nativeEntry = byPath.has("main.py")
    ? {
        file: "main.py",
        lang: "Python",
        command: "python3 main.py",
        source: byPath.get("main.py") ?? "",
      }
    : byPath.has("Main.java")
      ? {
          file: "Main.java",
          lang: "Java",
          command: "javac Main.java && java Main",
          source: byPath.get("Main.java") ?? "",
        }
      : byPath.has("main.c")
        ? {
            file: "main.c",
            lang: "C Programming",
            command: "gcc -Wall -Wextra -std=c11 main.c -o app && ./app",
            source: byPath.get("main.c") ?? "",
          }
        : null;

  if (nativeEntry && !byPath.has("index.html")) {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(nativeEntry.lang)} Workspace</title>
    <style>
      body { font-family: Inter, system-ui, sans-serif; background: #0a0a0a; color: #ffffff; margin: 0; padding: 1.5rem; }
      .card { background: #121212; border: 1px solid #262626; border-radius: 12px; padding: 1.25rem; max-width: 720px; }
      .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; }
      .badge { font-family: ui-monospace, monospace; font-size: 11px; color: #ff8a3d; background: rgba(255,107,0,0.14); border: 1px solid rgba(255,107,0,0.4); padding: 2px 8px; border-radius: 999px; }
      .cmd { font-family: ui-monospace, monospace; font-size: 12px; background: #050505; border: 1px solid #262626; padding: 0.65rem 0.85rem; border-radius: 8px; color: #ff8a3d; margin: 0.75rem 0 1rem; }
      pre { font-family: ui-monospace, monospace; font-size: 12px; background: #050505; border: 1px solid #262626; padding: 0.85rem; border-radius: 8px; overflow-x: auto; color: #e5e5e5; margin: 0; line-height: 1.5; }
      p { color: #b3b3b3; font-size: 12px; line-height: 1.5; margin: 0; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="top">
        <strong>${escapeHtml(nativeEntry.file)}</strong>
        <span class="badge">${escapeHtml(nativeEntry.lang)}</span>
      </div>
      <p>WebContainer runs Node.js/JavaScript directly in the browser. Compile and run this ${escapeHtml(nativeEntry.lang)} source locally with:</p>
      <div class="cmd">$ ${escapeHtml(nativeEntry.command)}</div>
      <pre>${escapeHtml(nativeEntry.source)}</pre>
    </div>
  </body>
</html>`;
  }

  const webEntry = findWebComponentEntry(byPath);
  const indexHtml = byPath.get("index.html");
  if (
    webEntry &&
    (webEntry.content.includes("return (") ||
      webEntry.content.includes("return <") ||
      webEntry.content.includes("React"))
  ) {
    const safeAppJson = JSON.stringify(webEntry.content);
    const safeStackLabel = escapeHtml(webEntry.stackLabel);
    const safeEntryPath = escapeHtml(webEntry.path);
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Instant Preview — ${safeStackLabel}</title>
    ${cssBlocks}
    <style>
      .preview-banner {
        position: fixed; bottom: 10px; right: 10px;
        font: 11px/1.3 ui-monospace, monospace;
        background: rgba(18, 18, 18, 0.94); color: #ff8a3d;
        border: 1px solid #262626; border-radius: 8px; padding: 6px 10px;
        z-index: 50;
      }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <div class="preview-banner">Instant Preview · ${safeStackLabel} (${safeEntryPath}) — click Run Project for full dev server</div>
    <script>
      (function () {
        var src = ${safeAppJson};
        var root = document.getElementById("root");
        var stateValues = {};
        var setterToVar = {};
        var stateRegex = /const\\s+\\[(\\w+)\\s*,\\s*(\\w+)\\]\\s*=\\s*useState(?:<[^>]+>)?\\(([^)]*)\\)/g;
        var stMatch;
        while ((stMatch = stateRegex.exec(src)) !== null) {
          var vName = stMatch[1];
          var sName = stMatch[2];
          var initRaw = stMatch[3].trim();
          var initVal = initRaw;
          if (/^-?\\d+(\\.\\d+)?$/.test(initRaw)) initVal = Number(initRaw);
          else if (initRaw === "true") initVal = true;
          else if (initRaw === "false") initVal = false;
          else if ((initRaw.startsWith('"') && initRaw.endsWith('"')) || (initRaw.startsWith("'") && initRaw.endsWith("'"))) {
            initVal = initRaw.slice(1, -1);
          }
          stateValues[vName] = initVal;
          setterToVar[sName] = vName;
        }

        function extractJsx(code) {
          var m = code.match(/return\\s*\\(([\\s\\S]*)\\);\\s*\\}/);
          if (m) return m[1];
          var m2 = code.match(/return\\s*(<[\\s\\S]*>);\\s*\\}/);
          return m2 ? m2[1] : null;
        }

        function render() {
          var rawJsx = extractJsx(src);
          if (!rawJsx) {
            root.innerHTML = "<pre style='color:#ffffff;padding:1rem;white-space:pre-wrap;'>" + src.replace(/</g, "&lt;") + "</pre>";
            return;
          }
          var clickHandlers = [];
          var html = rawJsx
            .replace(/<>|<\\/>/g, "")
            .replace(/className=/g, "class=")
            .replace(/style=\\{\\{([^}]*)\\}\\}/g, "")
            .replace(/onClick=\\{([\\s\\S]*?)\\}(?=\\s|>|\\n)/g, function (_full, expr) {
              var idx = clickHandlers.length;
              clickHandlers.push(expr.trim());
              return 'data-aether-click="' + idx + '"';
            })
            .replace(/on(?:Change|Submit)=\\{[^}]*\\}/g, "")
            .replace(/\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}/g, function (_m, ident) {
              return ident in stateValues ? String(stateValues[ident]) : ident;
            });

          root.innerHTML = html;

          var clickable = root.querySelectorAll("[data-aether-click]");
          clickable.forEach(function (el) {
            el.addEventListener("click", function () {
              var expr = clickHandlers[Number(el.getAttribute("data-aether-click"))];
              if (!expr) return;
              var incMatch = expr.match(/(\\w+)\\s*\\(\\s*\\(?(\\w+)\\)?\\s*=>\\s*\\2\\s*\\+\\s*(\\d+)\\s*\\)/);
              if (incMatch && setterToVar[incMatch[1]]) {
                var target = setterToVar[incMatch[1]];
                stateValues[target] = Number(stateValues[target] || 0) + Number(incMatch[3]);
                render();
                return;
              }
              var toggleMatch = expr.match(/(\\w+)\\s*\\(\\s*\\(?(\\w+)\\)?\\s*=>/);
              if (toggleMatch && setterToVar[toggleMatch[1]]) {
                var tVar = setterToVar[toggleMatch[1]];
                if (typeof stateValues[tVar] === "boolean") {
                  stateValues[tVar] = !stateValues[tVar];
                } else if (stateValues[tVar] === "dark") {
                  stateValues[tVar] = "light";
                } else if (stateValues[tVar] === "light") {
                  stateValues[tVar] = "dark";
                }
                render();
              }
            });
          });
        }

        render();
      })();
    </script>
  </body>
</html>`;
  }

  if (indexHtml) {
    return indexHtml.replace("</head>", `${cssBlocks}\n</head>`);
  }

  return `<!doctype html>
<html>
  <body style="font-family:system-ui;background:#0a0a0a;color:#ffffff;padding:2rem;">
    <h3>Instant Preview</h3>
    <p>Click <strong>Run Project</strong> to boot the WebContainer dev server.</p>
  </body>
</html>`;
}
