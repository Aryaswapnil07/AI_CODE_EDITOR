import type { ToolCall, ToolDefinition } from "@/providers/types";
import {
  assertSafeProjectPath,
  isAgentWritablePath,
  PathGuardError,
  validateAgentCommand,
} from "./pathGuard";

/**
 * Extracts <tool_call>{...}</tool_call> blocks emitted by local models that
 * do not support Ollama's native OpenAI-style tool_calls parameter.
 */
export function parseInlineToolCalls(content: string): ToolCall[] {
  const calls: ToolCall[] = [];
  const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    try {
      const parsed = JSON.parse(match[1]) as {
        name?: string;
        arguments?: Record<string, unknown>;
      };
      if (parsed.name) {
        calls.push({
          type: "function",
          function: {
            name: parsed.name,
            arguments: parsed.arguments ?? {},
          },
        });
      }
    } catch {
      // Ignore malformed JSON tool call
    }
  }
  return calls;
}

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List all source files in the current project.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the complete text content of a project file.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative path, e.g. src/App.jsx",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Propose writing a complete file in the project. Subject to user diff approval when approval mode is enabled.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Project-relative path, e.g. src/components/Header.jsx",
          },
          content: {
            type: "string",
            description: "Complete file content (never partial snippets).",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run an allow-listed npm command inside the project sandbox (e.g. 'npm run build', 'npm install lucide-react').",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "Exact npm command to execute.",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_terminal_output",
      description:
        "Read recent terminal and Vite/build logs to diagnose errors.",
      parameters: {
        type: "object",
        properties: {
          lines: {
            type: "number",
            description: "Number of trailing log lines to read (default 60).",
          },
        },
      },
    },
  },
];

export interface AgentToolEnvironment {
  listFiles: () => Promise<string[]>;
  readFile: (path: string) => Promise<string>;
  stageOrWriteFile: (path: string, content: string) => Promise<{ staged: boolean }>;
  confirmCommand?: (command: string) => Promise<boolean>;
  runNpmCommand: (
    bin: "npm",
    args: string[]
  ) => Promise<{ exitCode: number; output: string }>;
  readTerminalOutput: (lines?: number) => Promise<string>;
}

export function parseToolArguments(
  rawArgs: Record<string, unknown> | string
): Record<string, unknown> {
  if (typeof rawArgs === "string") {
    try {
      const parsed = JSON.parse(rawArgs);
      return typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return rawArgs ?? {};
}

/**
 * Executes a single agent tool call with strict path guard, npm allow-list,
 * and approval staging semantics.
 */
export async function executeAgentTool(
  name: string,
  rawArgs: Record<string, unknown> | string,
  env: AgentToolEnvironment
): Promise<{ output: string; ok: boolean; stagedPath?: string }> {
  const args = parseToolArguments(rawArgs);

  try {
    switch (name) {
      case "list_files": {
        const files = await env.listFiles();
        return {
          ok: true,
          output: files.length > 0 ? files.join("\n") : "(project is empty)",
        };
      }

      case "read_file": {
        const rawPath = String(args.path ?? "");
        const safePath = assertSafeProjectPath(rawPath);
        const content = await env.readFile(safePath);
        const bounded =
          content.length > 16_000
            ? `${content.slice(0, 16_000)}\n... [truncated]`
            : content;
        return { ok: true, output: bounded };
      }

      case "write_file": {
        const rawPath = String(args.path ?? "");
        const content = String(args.content ?? "");
        const safePath = assertSafeProjectPath(rawPath);
        if (!isAgentWritablePath(safePath)) {
          return {
            ok: false,
            output: `Write blocked by path guard: "${safePath}" is read-only.`,
          };
        }
        const { staged } = await env.stageOrWriteFile(safePath, content);
        return {
          ok: true,
          stagedPath: staged ? safePath : undefined,
          output: staged
            ? `Staged diff for "${safePath}" awaiting user approval in the Diff Editor.`
            : `Wrote "${safePath}" (${content.length} chars).`,
        };
      }

      case "run_command": {
        const command = String(args.command ?? "");
        const check = validateAgentCommand(command);
        if (!check.ok || !check.bin || !check.args) {
          return {
            ok: false,
            output: `Command rejected by sandbox guard: ${check.reason ?? "disallowed"}`,
          };
        }
        const canonicalCmd = `${check.bin} ${check.args.join(" ")}`;
        if (env.confirmCommand) {
          const approved = await env.confirmCommand(canonicalCmd);
          if (!approved) {
            return {
              ok: false,
              output: `Command "${canonicalCmd}" declined by user approval policy.`,
            };
          }
        }
        const res = await env.runNpmCommand(check.bin, check.args);
        const trimmedOut =
          res.output.length > 6000
            ? res.output.slice(res.output.length - 6000)
            : res.output;
        return {
          ok: res.exitCode === 0,
          output: `Exit code: ${res.exitCode}\n${trimmedOut}`,
        };
      }

      case "read_terminal_output": {
        const lines = typeof args.lines === "number" ? args.lines : 60;
        const out = await env.readTerminalOutput(lines);
        return { ok: true, output: out || "(no terminal output yet)" };
      }

      default:
        return {
          ok: false,
          output: `Unknown tool "${name}". Available tools: list_files, read_file, write_file, run_command, read_terminal_output.`,
        };
    }
  } catch (err) {
    if (err instanceof PathGuardError) {
      return { ok: false, output: err.message };
    }
    return {
      ok: false,
      output: `Tool "${name}" failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function formatToolStepTitle(
  name: string,
  rawArgs: Record<string, unknown> | string
): string {
  const args = parseToolArguments(rawArgs);
  switch (name) {
    case "list_files":
      return "Listing project files";
    case "read_file":
      return `Reading ${String(args.path ?? "file")}`;
    case "write_file":
      return `Proposing edit to ${String(args.path ?? "file")}`;
    case "run_command":
      return `Running ${String(args.command ?? "command")}`;
    case "read_terminal_output":
      return "Inspecting terminal output";
    default:
      return `Calling ${name}`;
  }
}
