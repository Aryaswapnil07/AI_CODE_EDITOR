import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { hashSecretToken, verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { evaluatePasswordStrength } from "@/lib/passwordStrength";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { revokeOtherUserSessions, writeAuditLog } from "@/lib/sessionManager";

const resetSchema = z.object({
  token: z.string().min(16).max(256),
  password: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "reset-password",
    limit: 8,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 12 * 1024);
    if (!body.ok) return body.response;
    const parsed = resetSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid reset payload." },
        { status: 400 }
      );
    }

    if (parsed.data.password !== parsed.data.confirmPassword) {
      return Response.json({ error: "Passwords do not match." }, { status: 400 });
    }

    const tokenHash = hashSecretToken(`reset_password:${parsed.data.token}`);
    const tokenRow = await db.authToken.findUnique({ where: { tokenHash } });
    if (
      !tokenRow ||
      tokenRow.type !== "reset_password" ||
      tokenRow.usedAt ||
      tokenRow.expiresAt.getTime() < Date.now() ||
      !tokenRow.userId
    ) {
      return Response.json(
        { error: "Reset token is invalid or has expired." },
        { status: 400 }
      );
    }

    const strength = evaluatePasswordStrength(
      parsed.data.password,
      tokenRow.email
    );
    if (!strength.valid) {
      return Response.json(
        {
          error:
            strength.feedback[0] ??
            "Password must contain uppercase, lowercase, and a number.",
        },
        { status: 400 }
      );
    }

    const recentPasswords = await db.passwordHistory.findMany({
      where: { userId: tokenRow.userId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { passwordHash: true },
    });
    if (recentPasswords.some((p) => verifyPassword(parsed.data.password, p.passwordHash))) {
      return Response.json(
        { error: "You cannot reuse any of your last 5 passwords." },
        { status: 400 }
      );
    }

    const nextHash = hashPassword(parsed.data.password);
    const uid = tokenRow.userId;
    await db.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: tokenRow.id },
        data: { usedAt: new Date() },
      });
      await tx.user.update({
        where: { id: uid },
        data: {
          passwordHash: nextHash,
          passwordUpdatedAt: new Date(),
        },
      });
      await tx.passwordHistory.create({
        data: { userId: uid, passwordHash: nextHash },
      });
    });

    // Invalidate all existing sessions across devices on password reset
    await revokeOtherUserSessions(tokenRow.userId);
    await writeAuditLog({
      userId: tokenRow.userId,
      event: "password_reset_completed",
      detail: "Reset password and revoked all active sessions",
      req,
    });

    return Response.json({ reset: true });
  } catch (err) {
    return safeApiError(err, "Failed to reset password.", 500);
  }
}
