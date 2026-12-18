# AetherCode — Browser AI Code Editor

A browser-native AI code editor built with **Next.js 16 (App Router)**, **Monaco Editor**, **WebContainer API**, **xterm.js**, **Ollama**, **Google Gemini**, and **Prisma (SQLite)**.

## Architecture Overview

```mermaid
flowchart LR
  Browser["Browser IDE (/ide/[projectId])"] --> Monaco["Monaco Editor + DiffEditor + FIM + Cmd+K"]
  Browser --> Tree["File Tree + Multi-file Tabs"]
  Browser --> WC["WebContainer API (Node.js + Vite HMR)"]
  Browser --> Term["xterm.js + Build Error Capture"]
  Browser --> Preview["Live Preview iframe"]
  Browser --> Agent["Browser Agent Loop (max 8 steps + Approval Diffs)"]
  Browser -->|fetch /api/*| Next["Next.js Server Route Handlers (Zod validated)"]
  Next --> Ollama["Local Ollama (localhost:11434)"]
  Next --> Gemini["Google Gemini API (cloud fallback)"]
  Next --> Prisma["Prisma ORM + SQLite (dev) / Postgres (deploy)"]
```

## Key Capabilities

- **Zero-re-render IDE State Architecture**: File content while typing stays inside Monaco `ITextModel` instances and `useRef` maps; split `StateCtx` / `DispatchCtx` React contexts prevent keystroke and token-streaming re-renders across panes.
- **In-Browser WebContainer Runtime**: Cross-origin isolation headers (`COOP: same-origin`, `COEP: credentialless`) scoped strictly to `/ide/:path*`, singleton `getWebContainer()` safe under React Strict Mode, `npm install` + `npm run dev` piped to `xterm.js`, live preview `iframe` with Desktop/Tablet/Mobile viewports, and debounced HMR file sync.
- **Multi-Provider LLM Abstraction (`providers/`)**:
  - `OllamaProvider`: `/api/tags` model discovery, `/api/chat` NDJSON streaming + tool calling, `/api/generate` Fill-in-the-Middle (`suffix`) ghost-text autocomplete.
  - `GeminiProvider`: Cloud fallback converting Gemini SSE and `functionCall` payloads into the exact same NDJSON and tool-call contract.
- **Code-Aware AI + Diff Reviewer**: Budget-bounded context builder (`lib/context.ts`), resilient multi-format code block parser (`lib/parseCode.ts`), Monaco `DiffEditor` with line stats and `Accept` / `Reject` / `Accept All` / `Reject All`, plus one-click **Fix with AI** from captured terminal errors.
- **Cmd+K Inline Edits & Ghost-Text Autocomplete**: Floating inline edit widget over cursor/selection and debounced (400ms), abortable, prefix-cached FIM inline completions.
- **Sandboxed Autonomous Agent Mode (`lib/agent.ts`, `lib/tools.ts`, `lib/pathGuard.ts`)**:
  - Tools: `list_files`, `read_file`, `write_file`, `run_command`, `read_terminal_output`.
  - Safety guards: hard iteration cap, path traversal & protected-directory blocking, strict `npm`-only allow-list with metacharacter rejection, and **Approval Mode** staging every `write_file` call as a diff until approved.
- **Persistence & Optional Auth**: Projects, file snapshots, and per-project chat history persisted in SQLite via Prisma; optional signed-cookie accounts (`jose` + `scrypt`) filter owned projects while keeping guest workspaces zero-friction.

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Initialize the SQLite database**:
   ```bash
   npx prisma generate
   npx prisma db push
   ```
3. **Start Ollama locally (optional if using Gemini)**:
   ```bash
   ollama pull qwen2.5-coder:7b
   ollama serve
   ```
4. **Run the dev server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in **Chrome** or **Edge**.

## Scripts & Testing

- `npm test` — Run Vitest unit tests (`fileTree`, `pathGuard`, `parseCode`, `context`, `tools`, `ndjson`).
- `npm run test:e2e` — Run Playwright end-to-end tests.
- `npm run build` — Production build verification.
- `npm run lint` — ESLint check.

## Known Limitations & Licensing

- **Browser Support**: WebContainers require `Cross-Origin-Opener-Policy` + `Cross-Origin-Embedder-Policy` and `SharedArrayBuffer` (best experienced in Chromium-based browsers such as Chrome or Edge).
- **WebContainer License**: StackBlitz's `@webcontainer/api` is free for personal, learning, and open-source use; commercial production deployments require a StackBlitz license.
- **Hosted Deployments**: A cloud server cannot reach your machine's `localhost:11434`. In hosted deployments, configure `GEMINI_API_KEY` or enter a reachable Ollama URL in Settings.
