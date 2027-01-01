import { cookies } from "next/headers";
import { connection } from "next/server";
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
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { evaluatePasswordStrength } from "@/lib/passwordStrength";
import { loadProfileSummary } from "@/lib/profileData";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { revokeOtherUserSessions, writeAuditLog } from "@/lib/sessionManager";

const patchProfileSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_profile"),
    name: z.string().trim().min(1, "Display name is required").max(64),
  }),
  z.object({
    action: z.literal("change_password"),
    currentPassword: z.string().min(6).max(128),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(128),
  }),
]);

export async function GET() {
  await connection();
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  const summary = await loadProfileSummary(sessionUser);
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = checkRateLimit(
    req,
    { bucket: "profile-write", limit: 15, windowMs: 60_000 },
    sessionUser.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const bodyResult = await readBoundedJson(req, 16 * 1024);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = patchProfileSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile update." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "update_profile") {
      const updated = await db.user.update({
        where: { id: sessionUser.id },
        data: { name: parsed.data.name },
        select: { id: true, email: true, name: true, createdAt: true },
      });

      const token = await signSessionToken(
        {
          id: updated.id,
          email: updated.email,
          name: updated.name,
          sid: sessionUser.sid,
        },
        1000 * 60 * 60 * 24
      );
      const cookieStore = await cookies();
      cookieStore.set(
        SESSION_COOKIE_NAME,
        token,
        await buildSessionCookieOptions(req, 60 * 60 * 24)
      );

      return Response.json({
        user: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
        },
      });
    }

    const dbUser = await db.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, email: true, passwordHash: true },
    });
    if (
      !dbUser ||
      !dbUser.passwordHash ||
      !verifyPassword(parsed.data.currentPassword, dbUser.passwordHash)
    ) {
      return Response.json(
        { error: "Current password is incorrect." },
        { status: 400 }
      );
    }

    const strength = evaluatePasswordStrength(
      parsed.data.newPassword,
      dbUser.email
    );
    if (!strength.valid) {
      return Response.json(
        {
          error:
            strength.feedback[0] ??
            "Password must include uppercase, lowercase, and a number.",
        },
        { status: 400 }
      );
    }

    const nextPlainPassword = parsed.data.newPassword;
    const recent = await db.passwordHistory.findMany({
      where: { userId: sessionUser.id },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { passwordHash: true },
    });
    if (
      verifyPassword(nextPlainPassword, dbUser.passwordHash) ||
      recent.some((h) => verifyPassword(nextPlainPassword, h.passwordHash))
    ) {
      return Response.json(
        { error: "You cannot reuse any of your last 5 passwords." },
        { status: 400 }
      );
    }

    const nextHash = hashPassword(nextPlainPassword);
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: sessionUser.id },
        data: { passwordHash: nextHash, passwordUpdatedAt: new Date() },
      });
      await tx.passwordHistory.create({
        data: { userId: sessionUser.id, passwordHash: nextHash },
      });
    });

    await revokeOtherUserSessions(sessionUser.id, sessionUser.sid);
    await writeAuditLog({
      userId: sessionUser.id,
      event: "password_changed",
      detail: "Changed account password and revoked other sessions",
      req,
    });

    return Response.json({ updated: true });
  } catch (err) {
    return safeApiError(err, "Failed to update profile.", 500);
  }
}
