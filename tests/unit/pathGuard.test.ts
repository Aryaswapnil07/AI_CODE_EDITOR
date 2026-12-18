import { describe, expect, it } from "vitest";
import {
  assertSafeProjectPath,
  isAgentWritablePath,
  isSafeProjectPath,
  normalizeProjectPath,
  PathGuardError,
  shouldSkipSnapshotPath,
  validateAgentCommand,
} from "@/lib/pathGuard";

describe("pathGuard", () => {
  it("normalizes slashes and relative prefixes", () => {
    expect(normalizeProjectPath("./src\\components//App.tsx")).toBe(
      "src/components/App.tsx"
    );
    expect(normalizeProjectPath("/src/App.jsx/")).toBe("src/App.jsx");
  });

  it("rejects traversal, drive letters, and protected directories", () => {
    expect(isSafeProjectPath("../secret.txt")).toBe(false);
    expect(isSafeProjectPath("src/../../etc/passwd")).toBe(false);
    expect(isSafeProjectPath("C:\\Windows\\System32")).toBe(false);
    expect(isSafeProjectPath("node_modules/react/index.js")).toBe(false);
    expect(isSafeProjectPath(".git/config")).toBe(false);
    expect(isSafeProjectPath("src/App.tsx")).toBe(true);
    expect(() => assertSafeProjectPath("../bad.js")).toThrow(PathGuardError);
  });

  it("protects lockfiles from agent writes", () => {
    expect(isAgentWritablePath("package.json")).toBe(true);
    expect(isAgentWritablePath("package-lock.json")).toBe(false);
    expect(isAgentWritablePath("pnpm-lock.yaml")).toBe(false);
  });

  it("skips build and dependency directories in snapshots", () => {
    expect(shouldSkipSnapshotPath("node_modules/vite/index.js")).toBe(true);
    expect(shouldSkipSnapshotPath("dist/assets/main.js")).toBe(true);
    expect(shouldSkipSnapshotPath("src/main.jsx")).toBe(false);
  });

  it("allows safe npm commands and rejects shell injection", () => {
    expect(validateAgentCommand("npm install lucide-react")).toEqual({
      ok: true,
      bin: "npm",
      args: ["install", "lucide-react"],
    });
    expect(validateAgentCommand("npm run build")).toEqual({
      ok: true,
      bin: "npm",
      args: ["run", "build"],
    });
    expect(validateAgentCommand("rm -rf /").ok).toBe(false);
    expect(validateAgentCommand("npm install foo && cat /etc/passwd").ok).toBe(
      false
    );
    expect(validateAgentCommand("npm run").ok).toBe(false);
    expect(validateAgentCommand("npm install ../evil").ok).toBe(false);
  });
});
