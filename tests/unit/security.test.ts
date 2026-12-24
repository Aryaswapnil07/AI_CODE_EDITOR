import { describe, expect, it, vi } from "vitest";
import {
  canAccessProject,
  hashPassword,
  projectOwnershipWhere,
  scopedProjectListWhere,
  signGuestProjectIds,
  signSessionToken,
  verifyGuestProjectIds,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { SsrfGuardError, validateOllamaBaseUrl } from "@/lib/ssrfGuard";
import { executeAgentTool, type AgentToolEnvironment } from "@/lib/tools";

describe("security controls", () => {
  it("blocks SSRF targets: cloud metadata, private IPs, non-11434 loopback, and file URIs", async () => {
    await expect(
      validateOllamaBaseUrl("http://169.254.169.254/latest/meta-data/")
    ).rejects.toThrow(SsrfGuardError);
    await expect(
      validateOllamaBaseUrl("http://10.0.0.5:11434")
    ).rejects.toThrow(SsrfGuardError);
    await expect(
      validateOllamaBaseUrl("http://192.168.1.50:11434")
    ).rejects.toThrow(SsrfGuardError);
    await expect(
      validateOllamaBaseUrl("http://127.0.0.1:5432")
    ).rejects.toThrow(SsrfGuardError);
    await expect(
      validateOllamaBaseUrl("file:///etc/passwd")
    ).rejects.toThrow(SsrfGuardError);
    await expect(
      validateOllamaBaseUrl("http://admin:secret@localhost:11434")
    ).rejects.toThrow(SsrfGuardError);

    await expect(
      validateOllamaBaseUrl("http://localhost:11434")
    ).resolves.toBe("http://localhost:11434");
  });

  it("enforces per-bucket sliding window rate limits", () => {
    const req = new Request("http://localhost:3000/api/chat", {
      headers: { "x-forwarded-for": "203.0.113.99" },
    });
    const cfg = { bucket: "test-chat", limit: 2, windowMs: 60_000 };

    expect(checkRateLimit(req, cfg, "u1").allowed).toBe(true);
    expect(checkRateLimit(req, cfg, "u1").allowed).toBe(true);
    const blocked = checkRateLimit(req, cfg, "u1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("prevents IDOR across users and rejects tampered session tokens", async () => {
    const userA = { id: "user-a", email: "a@example.com", name: "Alice" };
    const userB = { id: "user-b", email: "b@example.com", name: "Bob" };

    expect(canAccessProject("user-a", userA)).toBe(true);
    expect(canAccessProject("user-a", userB)).toBe(false);
    expect(canAccessProject("user-a", null)).toBe(false);
    expect(projectOwnershipWhere(userB)).toEqual({
      OR: [{ userId: "user-b" }, { userId: null }],
    });

    const token = await signSessionToken(userA);
    expect(await verifySessionToken(token)).toEqual(userA);
    expect(await verifySessionToken(`${token}tampered`)).toBeNull();

    const hash = hashPassword("correct-horse-battery");
    expect(verifyPassword("correct-horse-battery", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("requires explicit user confirmation before executing agent npm commands", async () => {
    const runNpmCommand = vi.fn(async () => ({ exitCode: 0, output: "ok" }));
    const deniedEnv: AgentToolEnvironment = {
      listFiles: async () => [],
      readFile: async () => "",
      stageOrWriteFile: async () => ({ staged: true }),
      confirmCommand: vi.fn(async () => false),
      runNpmCommand,
      readTerminalOutput: async () => "",
    };

    const deniedRes = await executeAgentTool(
      "run_command",
      { command: "npm run build" },
      deniedEnv
    );
    expect(deniedRes.ok).toBe(false);
    expect(deniedRes.output).toContain("declined");
    expect(runNpmCommand).not.toHaveBeenCalled();

    const allowedEnv: AgentToolEnvironment = {
      ...deniedEnv,
      confirmCommand: vi.fn(async () => true),
    };
    const allowedRes = await executeAgentTool(
      "run_command",
      { command: "npm run build" },
      allowedEnv
    );
    expect(allowedRes.ok).toBe(true);
    expect(runNpmCommand).toHaveBeenCalledWith("npm", ["run", "build"]);
  });

  it("isolates per-visitor guest workspace quotas with signed cookies", async () => {
    const token = await signGuestProjectIds(["proj-1", "proj-2"]);
    expect(await verifyGuestProjectIds(token)).toEqual(["proj-1", "proj-2"]);
    expect(await verifyGuestProjectIds(`${token}bad`)).toBeNull();

    expect(scopedProjectListWhere(null, ["proj-1"])).toEqual({
      id: { in: ["proj-1"] },
      userId: null,
    });
    expect(scopedProjectListWhere(null, null)).toEqual({
      id: { in: [] },
      userId: null,
    });
  });
});
