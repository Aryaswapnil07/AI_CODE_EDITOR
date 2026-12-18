import { connection } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  buildSessionCookieOptions,
  getSessionUser,
  hashPassword,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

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

    const cookieStore = await cookies();

    if (parsed.data.action === "logout") {
      cookieStore.delete(SESSION_COOKIE_NAME);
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
        select: { id: true, email: true, name: true },
      });

      const token = await signSessionToken(created);
      cookieStore.set(
        SESSION_COOKIE_NAME,
        token,
        await buildSessionCookieOptions(req)
      );

      return Response.json({ user: created }, { status: 201 });
    }

    const user = await db.user.findUnique({ where: { email } });
    if (
      !user ||
      !user.passwordHash ||
      !verifyPassword(parsed.data.password, user.passwordHash)
    ) {
      return Response.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const sessionUser = { id: user.id, email: user.email, name: user.name };
    const token = await signSessionToken(sessionUser);
    cookieStore.set(
      SESSION_COOKIE_NAME,
      token,
      await buildSessionCookieOptions(req)
    );

    return Response.json({ user: sessionUser });
  } catch (err) {
    return safeApiError(err, "Authentication service unavailable.", 500);
  }
}
