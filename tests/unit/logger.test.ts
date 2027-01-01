import { describe, expect, it, vi } from "vitest";
import { logError } from "@/lib/logger";

describe("structured logger redaction", () => {
  it("redacts sensitive keys from JSON error logs", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      logError("auth_failure", new Error("Bad credentials"), {
        password: "secret-password",
        apiKey: "AIzaSecret",
        authorization: "Bearer secret-jwt",
        email: "ada@example.com",
      });

      expect(spy).toHaveBeenCalledTimes(1);
      const logged = String(spy.mock.calls[0]?.[0] ?? "");
      const parsed = JSON.parse(logged) as Record<string, unknown>;
      expect(parsed.event).toBe("auth_failure");
      expect(parsed.password).toBe("[REDACTED]");
      expect(parsed.apiKey).toBe("[REDACTED]");
      expect(parsed.authorization).toBe("[REDACTED]");
      expect(parsed.email).toBe("ada@example.com");
    } finally {
      spy.mockRestore();
    }
  });
});
