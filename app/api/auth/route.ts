import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  getSessionUser,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import {
  ensureUserBootstrapRecords,
  issueUserSession,
  revokeCurrentSession,
} from "@/lib/sessionManager";

const authActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("login"),
    email: z.string().email().max(160),
    password: z.string().min(6).max(128),
  }),
  z.object({
    action: z.literal("register"),
    email: z.string().email().max(160),
    name: z.string().min(1).max(64).optional(),
    password: z.string().min(6).max(128),
  }),
  z.object({
    action: z.literal("logout"),
  }),
]);

export async function GET() {
  await connection();
  const user = await getSessionUser();
  return Response.json({ user });
}

export async function POST(req: Request) {
  const rl = checkRateLimit(req, {
    bucket: "auth",
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const bodyResult = await readBoundedJson(req, 16 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = authActionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid authentication payload." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "logout") {
      await revokeCurrentSession();
      return Response.json({ user: null });
    }

    const email = parsed.data.email.toLowerCase().trim();

    if (parsed.data.action === "register") {
      const existing = await db.user.findUnique({ where: { email } });
      if (existing) {
        return Response.json(
          { error: "An account with this email already exists." },
          { status: 409 }
        );
      }

      const created = await db.user.create({
        data: {
          email,
          name: parsed.data.name?.trim() || email.split("@")[0],
          passwordHash: hashPassword(parsed.data.password),
        },
        select: { id: true, email: true, name: true, username: true, role: true },
      });

      await ensureUserBootstrapRecords(created.id, { displayName: created.name });
      const { sessionUser } = await issueUserSession({
        req,
        user: created,
        method: "password",
      });

      return Response.json({ user: sessionUser }, { status: 201 });
    }

    const user = await db.user.findUnique({
      where: { email },
      include: { twoFactor: true },
    });
    if (
      !user ||
      user.deletedAt ||
      !user.passwordHash ||
      !verifyPassword(parsed.data.password, user.passwordHash)
    ) {
      return Response.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (user.twoFactor?.enabled) {
      return Response.json(
        { error: "Two-factor authentication is enabled. Sign in via /login." },
        { status: 403 }
      );
    }

    await ensureUserBootstrapRecords(user.id, { displayName: user.name });
    const { sessionUser } = await issueUserSession({
      req,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        username: user.username,
        role: user.role,
      },
      method: "password",
    });

    return Response.json({ user: sessionUser });
  } catch (err) {
    return safeApiError(err, "Authentication service unavailable.", 500);
  }
}
