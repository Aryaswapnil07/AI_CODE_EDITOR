import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  currentUser: null as { id: string; email: string; name: string | null } | null,
  guestIds: null as string[] | null,
  projects: [
    { id: "proj-a", name: "User A Workspace", userId: "user-a" },
    { id: "proj-b", name: "User B Workspace", userId: "user-b" },
    { id: "proj-guest-1", name: "Guest Workspace", userId: null },
  ],
  sessions: [{ id: "sess-a", userId: "user-a", revokedAt: null as Date | null }],
  passkeys: [{ id: "pk-a", userId: "user-a" }],
};

vi.mock("next/server", () => ({
  connection: vi.fn(async () => {}),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  })),
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    getSessionUser: vi.fn(async () => state.currentUser),
    getGuestProjectIds: vi.fn(async () => state.guestIds),
  };
});

function matchesScope(
  project: { id: string; userId: string | null },
  where: unknown
): boolean {
  const w = JSON.stringify(where);
  if (!state.currentUser) {
    const allowedIds = state.guestIds ?? [];
    return project.userId === null && allowedIds.includes(project.id);
  }
  if (w.includes(`"userId":"${state.currentUser.id}"`)) {
    if (project.userId === state.currentUser.id) return true;
  }
  if (project.userId === null && (state.guestIds ?? []).includes(project.id)) {
    return true;
  }
  return false;
}

vi.mock("@/lib/db", () => ({
  db: {
    project: {
      findFirst: vi.fn(async ({ where }: { where: { AND?: Array<{ id?: string }> } }) => {
        const targetId = where?.AND?.[0]?.id;
        const found = state.projects.find((p) => p.id === targetId);
        if (!found) return null;
        return matchesScope(found, where) ? found : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { name?: string } }) => {
        const found = state.projects.find((p) => p.id === where.id);
        if (!found) throw new Error("Not found");
        if (data.name) found.name = data.name;
        return found;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = state.projects.findIndex((p) => p.id === where.id);
        if (idx === -1) throw new Error("Not found");
        return state.projects.splice(idx, 1)[0];
      }),
    },
    file: {
      findMany: vi.fn(async () => []),
    },
    session: {
      updateMany: vi.fn(
        async ({ where }: { where: { id: string; userId: string } }) => {
          const matched = state.sessions.filter(
            (s) => s.id === where.id && s.userId === where.userId && !s.revokedAt
          );
          for (const s of matched) s.revokedAt = new Date();
          return { count: matched.length };
        }
      ),
    },
    refreshToken: {
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    passkey: {
      deleteMany: vi.fn(
        async ({ where }: { where: { id: string; userId: string } }) => {
          const before = state.passkeys.length;
          state.passkeys = state.passkeys.filter(
            (pk) => !(pk.id === where.id && pk.userId === where.userId)
          );
          return { count: before - state.passkeys.length };
        }
      ),
    },
    auditLog: {
      create: vi.fn(async () => ({})),
    },
  },
}));

describe("cross-user authorization and CSRF route enforcement", () => {
  beforeEach(() => {
    state.currentUser = { id: "user-b", email: "b@example.com", name: "Bob" };
    state.guestIds = null;
    state.projects = [
      { id: "proj-a", name: "User A Workspace", userId: "user-a" },
      { id: "proj-b", name: "User B Workspace", userId: "user-b" },
      { id: "proj-guest-1", name: "Guest Workspace", userId: null },
    ];
    state.sessions = [{ id: "sess-a", userId: "user-a", revokedAt: null }];
    state.passkeys = [{ id: "pk-a", userId: "user-a" }];
  });

  it("blocks User B from reading, updating, or deleting User A's project", async () => {
    const projectRoute = await import("@/app/api/projects/[id]/route");

    const getRes = await projectRoute.GET(
      new Request("https://ide.example.com/api/projects/proj-a"),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(getRes.status).toBe(404);

    const patchRes = await projectRoute.PATCH(
      new Request("https://ide.example.com/api/projects/proj-a", {
        method: "PATCH",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(patchRes.status).toBe(404);

    const delRes = await projectRoute.DELETE(
      new Request("https://ide.example.com/api/projects/proj-a", {
        method: "DELETE",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
        },
      }),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(delRes.status).toBe(404);
    expect(state.projects.some((p) => p.id === "proj-a")).toBe(true);
  });

  it("blocks User B from accessing or modifying User A's project files and chat", async () => {
    const filesRoute = await import("@/app/api/projects/[id]/files/route");
    const chatRoute = await import("@/app/api/projects/[id]/chat/route");

    const filesGet = await filesRoute.GET(
      new Request("https://ide.example.com/api/projects/proj-a/files"),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(filesGet.status).toBe(404);

    const filesPut = await filesRoute.PUT(
      new Request("https://ide.example.com/api/projects/proj-a/files", {
        method: "PUT",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ files: [{ path: "main.js", content: "x" }] }),
      }),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(filesPut.status).toBe(404);

    const chatPost = await chatRoute.POST(
      new Request("https://ide.example.com/api/projects/proj-a/chat", {
        method: "POST",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Read secrets" }],
        }),
      }),
      { params: Promise.resolve({ id: "proj-a" }) }
    );
    expect(chatPost.status).toBe(404);
  });

  it("blocks User B from revoking User A's session or deleting User A's passkey", async () => {
    const sessionRoute = await import("@/app/api/auth/sessions/[id]/route");
    const passkeyRoute = await import("@/app/api/auth/passkeys/[id]/route");

    const sessRes = await sessionRoute.DELETE(
      new Request("https://ide.example.com/api/auth/sessions/sess-a", {
        method: "DELETE",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
        },
      }),
      { params: Promise.resolve({ id: "sess-a" }) }
    );
    expect(sessRes.status).toBe(404);
    expect(state.sessions[0].revokedAt).toBeNull();

    const pkRes = await passkeyRoute.DELETE(
      new Request("https://ide.example.com/api/auth/passkeys/pk-a", {
        method: "DELETE",
        headers: {
          host: "ide.example.com",
          origin: "https://ide.example.com",
        },
      }),
      { params: Promise.resolve({ id: "pk-a" }) }
    );
    expect(pkRes.status).toBe(404);
    expect(state.passkeys).toHaveLength(1);
  });

  it("rejects cross-origin CSRF writes on projects and profile routes", async () => {
    const projectRoute = await import("@/app/api/projects/[id]/route");
    const profileRoute = await import("@/app/api/profile/route");

    const csrfProj = await projectRoute.PATCH(
      new Request("https://ide.example.com/api/projects/proj-b", {
        method: "PATCH",
        headers: {
          host: "ide.example.com",
          origin: "https://attacker.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "CSRF" }),
      }),
      { params: Promise.resolve({ id: "proj-b" }) }
    );
    expect(csrfProj.status).toBe(403);

    const csrfProf = await profileRoute.PATCH(
      new Request("https://ide.example.com/api/profile", {
        method: "PATCH",
        headers: {
          host: "ide.example.com",
          origin: "https://attacker.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "update_profile", name: "CSRF" }),
      })
    );
    expect(csrfProf.status).toBe(403);
  });
});
