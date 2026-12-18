/**
 * Path sanitization and command allow-list guards for editor operations,
 * database persistence, WebContainer writes, and autonomous agent tools.
 */

const PROTECTED_PREFIXES = [
  "node_modules/",
  ".git/",
  ".next/",
  "dist/",
  "build/",
  ".vite/",
];

const AGENT_READONLY_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
]);

const ALLOWED_NPM_SUBCOMMANDS = new Set([
  "install",
  "i",
  "ci",
  "uninstall",
  "remove",
  "run",
  "test",
  "exec",
]);

const SHELL_METACHARACTERS = /[;&|`$<>\\!\n\r]/;

export class PathGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathGuardError";
  }
}

/**
 * Normalizes a project-relative path by converting backslashes to forward
 * slashes, collapsing duplicate slashes, and stripping leading `./` or `/`.
 */
export function normalizeProjectPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

/**
 * Returns true if the path is a safe relative path within the project sandbox.
 */
export function isSafeProjectPath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== "string") return false;
  if (rawPath.includes("\0")) return false;
  if (/^[a-zA-Z]:/.test(rawPath.trim())) return false;

  const normalized = normalizeProjectPath(rawPath);
  if (!normalized) return false;

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") {
      return false;
    }
  }

  for (const prefix of PROTECTED_PREFIXES) {
    const bare = prefix.slice(0, -1);
    if (normalized === bare || normalized.startsWith(prefix)) {
      return false;
    }
  }

  return true;
}

/**
 * Validates and returns a normalized safe path, throwing PathGuardError otherwise.
 */
export function assertSafeProjectPath(rawPath: string): string {
  const normalized = normalizeProjectPath(rawPath);
  if (!isSafeProjectPath(normalized)) {
    throw new PathGuardError(`Unsafe or invalid project path: "${rawPath}"`);
  }
  return normalized;
}

/**
 * Returns true if an autonomous agent is permitted to overwrite this path.
 */
export function isAgentWritablePath(rawPath: string): boolean {
  if (!isSafeProjectPath(rawPath)) return false;
  const normalized = normalizeProjectPath(rawPath);
  if (AGENT_READONLY_FILES.has(normalized)) return false;
  return true;
}

/**
 * Returns true if a file path should be skipped when taking database snapshots
 * or mounting user source files.
 */
export function shouldSkipSnapshotPath(rawPath: string): boolean {
  const normalized = normalizeProjectPath(rawPath);
  if (!normalized) return true;
  if (AGENT_READONLY_FILES.has(normalized)) return true;
  return PROTECTED_PREFIXES.some((prefix) => {
    const bare = prefix.slice(0, -1);
    return normalized === bare || normalized.startsWith(prefix);
  });
}

export interface CommandValidationResult {
  ok: boolean;
  bin?: "npm";
  args?: string[];
  reason?: string;
}

/**
 * Validates an agent shell command against a strict npm-only allow-list
 * with zero shell metacharacters.
 */
export function validateAgentCommand(command: string): CommandValidationResult {
  if (!command || typeof command !== "string") {
    return { ok: false, reason: "Command must be a non-empty string." };
  }

  const trimmed = command.trim();
  if (!trimmed) {
    return { ok: false, reason: "Command cannot be empty." };
  }

  if (SHELL_METACHARACTERS.test(trimmed)) {
    return {
      ok: false,
      reason: "Shell operators and metacharacters are not allowed.",
    };
  }

  const tokens = trimmed.split(/\s+/);
  const [bin, subcommand, ...rest] = tokens;

  if (bin !== "npm") {
    return {
      ok: false,
      reason: `Only "npm" commands are permitted in agent mode (got "${bin}").`,
    };
  }

  if (!subcommand || !ALLOWED_NPM_SUBCOMMANDS.has(subcommand)) {
    return {
      ok: false,
      reason: `Subcommand "npm ${subcommand ?? ""}" is not on the allow-list.`,
    };
  }

  if (subcommand === "run" && rest.length === 0) {
    return {
      ok: false,
      reason: `"npm run" requires a script name (e.g., "npm run build").`,
    };
  }

  // Block dangerous flags such as --prefix escaping the project root
  for (const arg of rest) {
    if (arg.includes("..")) {
      return {
        ok: false,
        reason: `Argument "${arg}" cannot contain parent directory traversal.`,
      };
    }
  }

  return {
    ok: true,
    bin: "npm",
    args: [subcommand, ...rest],
  };
}
