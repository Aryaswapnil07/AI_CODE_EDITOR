import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeAnalyticsMeta } from "@/lib/analytics";

const mockAuthUser = {
  id: "user_analytics_1",
  email: "analytics@example.com",
  name: "Analytics Dev",
  username: "analyticsdev",
  role: "developer",
};

const { getCurrentUserSpy, createSpy, findManySpy } = vi.hoisted(() => ({
  getCurrentUserSpy: vi.fn(),
  createSpy: vi.fn(),
  findManySpy: vi.fn(),
}));

const createdEvents: Array<{ userId: string | null; event: string; meta: string }> = [];

vi.mock("@/lib/auth", () => ({
  getSessionUser: getCurrentUserSpy,
}));

vi.mock("@/lib/db", () => ({
  db: {
    analyticsEvent: {
      create: createSpy,
      findMany: findManySpy,
    },
  },
}));

describe("activation analytics", () => {
  beforeEach(() => {
    createdEvents.length = 0;
    getCurrentUserSpy.mockReset();
    getCurrentUserSpy.mockResolvedValue(mockAuthUser);
    createSpy.mockReset();
    createSpy.mockImplementation(
      async ({ data }: { data: { userId: string | null; event: string; meta: string } }) => {
        createdEvents.push(data);
        return { id: "evt_1", ...data };
      }
    );
    findManySpy.mockReset();
    findManySpy.mockResolvedValue([
      { event: "signup_completed", createdAt: new Date() },
      { event: "workspace_created", createdAt: new Date() },
    ]);
  });

  it("strips disallowed or PII-like meta fields", () => {
    const encoded = sanitizeAnalyticsMeta({
      template: "next-app",
      email: "user@secret.com",
      prompt: "secret system code",
      language: "typescript",
      mode: "dev@bad.example",
    });

    const parsed = JSON.parse(encoded) as Record<string, unknown>;
    expect(parsed).toEqual({
      template: "next-app",
      language: "typescript",
    });
  });

  it("records validated analytics events and blocks cross-origin POST", async () => {
    const { POST } = await import("@/app/api/analytics/route");

    const badOriginReq = new Request("http://localhost:3000/api/analytics", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        Host: "localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event: "ide_run" }),
    });
    expect((await POST(badOriginReq)).status).toBe(403);

    const badEventReq = new Request("http://localhost:3000/api/analytics", {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        Host: "localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event: "arbitrary_drop_table" }),
    });
    expect((await POST(badEventReq)).status).toBe(400);

    const okReq = new Request("http://localhost:3000/api/analytics", {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        Host: "localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event: "ide_run",
        meta: { language: "python", token: "should_be_dropped" },
      }),
    });
    const res = await POST(okReq);
    expect(res.status).toBe(202);
    expect(createdEvents).toHaveLength(1);
    expect(createdEvents[0].userId).toBe("user_analytics_1");
    expect(createdEvents[0].meta).toBe('{"language":"python"}');
  });

  it("scopes GET /api/analytics strictly to the authenticated user", async () => {
    const { GET } = await import("@/app/api/analytics/route");

    getCurrentUserSpy.mockResolvedValueOnce(null);
    const unauthRes = await GET(new Request("http://localhost:3000/api/analytics"));
    expect(unauthRes.status).toBe(401);

    getCurrentUserSpy.mockResolvedValueOnce(mockAuthUser);
    const authRes = await GET(new Request("http://localhost:3000/api/analytics"));
    expect(authRes.status).toBe(200);
    expect(findManySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user_analytics_1" },
      })
    );
  });
});
