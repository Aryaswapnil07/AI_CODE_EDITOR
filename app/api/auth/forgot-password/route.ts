import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  generateOpaqueToken,
  getRequestOrigin,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "@/lib/mailer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";

const forgotSchema = z.object({
  email: z.string().trim().email("Valid email required").max(160),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "forgot-password",
    limit: 6,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  if (!isEmailDeliveryConfigured()) {
    return Response.json(
      {
        error:
          "Password reset emails require RESEND_API_KEY to be configured on the server.",
      },
      { status: 503 }
    );
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;

    const parsed = forgotSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Valid email is required." }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await db.user.findUnique({
      where: { email },
      select: { id: true, email: true, deletedAt: true },
    });

    if (user && !user.deletedAt) {
      const plain = generateOpaqueToken(32);
      await db.authToken.create({
        data: {
          userId: user.id,
          email: user.email,
          type: "reset_password",
          tokenHash: hashSecretToken(`reset_password:${plain}`),
          expiresAt: new Date(Date.now() + 30 * 60_000),
        },
      });

      const resetUrl = `${getRequestOrigin(req)}/reset-password?token=${encodeURIComponent(plain)}`;
      await sendTransactionalEmail({
        to: user.email,
        subject: "Reset your AetherCode password",
        text: `Reset your password (valid for 30 minutes, single use): ${resetUrl}`,
        html: `<p>Use this single-use link (valid for 30 minutes) to reset your password:</p><p><a href="${resetUrl}">Reset password</a></p>`,
      });

      await writeAuditLog({
        userId: user.id,
        event: "password_reset_requested",
        detail: "Issued expiring password reset token",
        req,
      });
    }

    // Anti-enumeration neutral response
    return Response.json({
      ok: true,
      message:
        "If an account exists for that email address, a password reset link has been sent.",
    });
  } catch (err) {
    return safeApiError(err, "Failed to process password reset request.", 500);
  }
}
