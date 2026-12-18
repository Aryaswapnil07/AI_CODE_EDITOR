import { isSafeProjectPath, normalizeProjectPath } from "./pathGuard";

export interface ParsedCodeEdit {
  path: string;
  content: string;
  language: string;
}

export interface ParseCodeResult {
  edits: ParsedCodeEdit[];
  warnings: string[];
}

const FENCE_OPEN_RE = /^```([^\r\n]*)$/;
const FENCE_CLOSE_RE = /^```\s*$/;

/**
 * Extracts an explicit file path from a markdown fence info string or
 * preceding prose/first-line comment.
 */
function extractPathFromInfo(info: string): { lang: string; path: string | null } {
  const trimmed = info.trim();
  if (!trimmed) return { lang: "", path: null };

  // Pattern: lang:path/to/file.tsx or tsx:src/App.tsx
  const colonMatch = trimmed.match(/^([a-zA-Z0-9_-]+):([^\s]+)$/);
  if (colonMatch) {
    return { lang: colonMatch[1], path: colonMatch[2] };
  }

  // Pattern: lang path="src/App.tsx" or file=src/App.tsx or title="src/App.tsx"
  const attrMatch = trimmed.match(
    /(?:file|path|title|filename)\s*=\s*["']?([^"'\s]+)["']?/i
  );
  if (attrMatch) {
    const lang = trimmed.split(/\s+/)[0] ?? "";
    return { lang, path: attrMatch[1] };
  }

  // Pattern: lang src/App.tsx (two tokens where second looks like a file path)
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2 && /[./]/.test(parts[1])) {
    return { lang: parts[0], path: parts[1].replace(/^["']|["']$/g, "") };
  }

  // Pattern: bare file path as the entire info string, e.g. ```src/App.tsx
  if (parts.length === 1 && /\.[a-zA-Z0-9]+$/.test(parts[0]) && parts[0].includes("/")) {
    return { lang: "", path: parts[0] };
  }

  return { lang: parts[0] ?? "", path: null };
}

function extractPathFromFirstComment(
  lines: string[]
): { path: string | null; consumedFirstLine: boolean } {
  if (lines.length === 0) return { path: null, consumedFirstLine: false };
  const first = lines[0].trim();

  // Matches: // filepath: src/App.jsx | // src/App.jsx | /* src/App.css */ | <!-- index.html --> | # src/foo.py
  const patterns = [
    /^\/\/\s*(?:file(?:path)?|path)\s*:\s*([^\s]+)\s*$/i,
    /^\/\/\s*([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+\.[a-zA-Z0-9]+)\s*$/,
    /^\/\*\s*(?:file(?:path)?|path)?\s*:?\s*([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]+)\s*\*\/$/i,
    /^<!--\s*(?:file(?:path)?|path)?\s*:?\s*([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]+)\s*-->$/i,
    /^#\s*(?:file(?:path)?|path)\s*:\s*([^\s]+)\s*$/i,
  ];

  for (const re of patterns) {
    const match = first.match(re);
    if (match) {
      return { path: match[1], consumedFirstLine: true };
    }
  }

  return { path: null, consumedFirstLine: false };
}

function extractPathFromPrecedingLines(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
    const line = lines[i].trim();
    if (!line) continue;
    // Matches: ### `src/App.jsx`, **src/App.jsx**, File: `src/App.jsx`, src/App.jsx:
    const match = line.match(
      /(?:^|\s|`|\*\*)(?:file\s*:\s*)?`?([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]+)`?(?:\*\*|:)?\s*$/i
    );
    if (match) {
      return match[1];
    }
    break;
  }
  return null;
}

/**
 * Parses markdown LLM responses into safe (path, content) file edits.
 * Handles multiple fence tagging styles and reports malformed or unsafe paths.
 */
export function parseCodeBlocks(markdown: string): ParseCodeResult {
  const lines = markdown.split(/\r?\n/);
  const editsMap = new Map<string, ParsedCodeEdit>();
  const warnings: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const openMatch = lines[i].match(FENCE_OPEN_RE);
    if (!openMatch) {
      i++;
      continue;
    }

    const { lang, path: infoPath } = extractPathFromInfo(openMatch[1]);
    const precedingSlice = lines.slice(Math.max(0, i - 3), i);
    const bodyLines: string[] = [];
    let closed = false;
    i++;

    while (i < lines.length) {
      if (FENCE_CLOSE_RE.test(lines[i])) {
        closed = true;
        i++;
        break;
      }
      bodyLines.push(lines[i]);
      i++;
    }

    if (!closed) {
      warnings.push("Ignored an unclosed code block at the end of the response.");
      continue;
    }

    let resolvedPath = infoPath;
    let finalBodyLines = bodyLines;

    if (!resolvedPath) {
      const commentProbe = extractPathFromFirstComment(bodyLines);
      if (commentProbe.path) {
        resolvedPath = commentProbe.path;
        if (commentProbe.consumedFirstLine) {
          finalBodyLines = bodyLines.slice(1);
        }
      }
    }

    if (!resolvedPath) {
      resolvedPath = extractPathFromPrecedingLines(precedingSlice);
    }

    if (!resolvedPath) {
      continue;
    }

    const normalized = normalizeProjectPath(resolvedPath);
    if (!isSafeProjectPath(normalized)) {
      warnings.push(`Skipped unsafe file path "${resolvedPath}".`);
      continue;
    }

    editsMap.set(normalized, {
      path: normalized,
      content: finalBodyLines.join("\n"),
      language: lang || "plaintext",
    });
  }

  return {
    edits: Array.from(editsMap.values()),
    warnings,
  };
}

/**
 * Computes added/removed line counts using a lightweight LCS diff for UI badges.
 */
export function computeLineDiffStats(
  before: string,
  after: string
): { added: number; removed: number } {
  if (before === after) return { added: 0, removed: 0 };

  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);

  // Guard against huge files by falling back to multiset line counting
  if (a.length * b.length > 250_000) {
    const aCounts = new Map<string, number>();
    for (const line of a) aCounts.set(line, (aCounts.get(line) ?? 0) + 1);
    let kept = 0;
    for (const line of b) {
      const c = aCounts.get(line) ?? 0;
      if (c > 0) {
        kept++;
        aCounts.set(line, c - 1);
      }
    }
    return {
      added: Math.max(0, b.length - kept),
      removed: Math.max(0, a.length - kept),
    };
  }

  const m = a.length;
  const n = b.length;
  const dp = new Uint32Array((m + 1) * (n + 1));
  const stride = n + 1;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i * stride + j] = dp[(i - 1) * stride + (j - 1)] + 1;
      } else {
        const up = dp[(i - 1) * stride + j];
        const left = dp[i * stride + (j - 1)];
        dp[i * stride + j] = up >= left ? up : left;
      }
    }
  }

  const lcs = dp[m * stride + n];
  return {
    added: n - lcs,
    removed: m - lcs,
  };
}
