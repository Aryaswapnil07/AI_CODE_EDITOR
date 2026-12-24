import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  generateNumericOtp,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "@/lib/mailer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { ensureUserBootstrapRecords, issueUserSession } from "@/lib/sessionManager";

const otpSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request"),
    email: z.string().trim().email().max(160),
  }),
  z.object({
    action: z.literal("verify"),
    email: z.string().trim().email().max(160),
    code: z.string().trim().regex(/^\d{6}$/, "Enter a 6-digit code"),
  }),
]);

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "email-otp",
    limit: 8,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = otpSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid OTP request." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await db.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        username: true,
        role: true,
        deletedAt: true,
        emailVerifiedAt: true,
      },
    });

    if (parsed.data.action === "request") {
      if (!isEmailDeliveryConfigured()) {
        return Response.json(
          {
            error:
              "Email OTP login requires RESEND_API_KEY to be configured on the server.",
          },
          { status: 503 }
        );
      }

      if (user && !user.deletedAt) {
        const otp = generateNumericOtp(6);
        await db.authToken.create({
          data: {
            userId: user.id,
            email: user.email,
            type: "email_otp_login",
            tokenHash: hashSecretToken(`email_otp_login:${user.id}:${otp}`),
            expiresAt: new Date(Date.now() + 10 * 60_000),
          },
        });
        await sendTransactionalEmail({
          to: user.email,
          subject: "Your AetherCode login code",
          text: `Your 6-digit login code is ${otp}. It expires in 10 minutes.`,
          html: `<p>Your AetherCode login code is:</p><h2>${otp}</h2><p>Expires in 10 minutes.</p>`,
        });
      }

      return Response.json({
        ok: true,
        message: "If an account matches that email, a 6-digit code was sent.",
      });
    }

    if (!user || user.deletedAt) {
      return Response.json({ error: "Invalid or expired OTP." }, { status: 401 });
    }

    const tokenHash = hashSecretToken(
      `email_otp_login:${user.id}:${parsed.data.code}`
    );
    const row = await db.authToken.findUnique({ where: { tokenHash } });
    if (
      !row ||
      row.type !== "email_otp_login" ||
      row.usedAt ||
      row.expiresAt.getTime() < Date.now()
    ) {
      return Response.json({ error: "Invalid or expired OTP." }, { status: 401 });
    }

    await db.$transaction([
      db.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      ...(user.emailVerifiedAt
        ? []
        : [
            db.user.update({
              where: { id: user.id },
              data: { emailVerifiedAt: new Date() },
            }),
          ]),
    ]);

    await ensureUserBootstrapRecords(user.id, { displayName: user.name });
    const { sessionUser } = await issueUserSession({
      req,
      user,
      method: "email_otp",
    });

    return Response.json({ user: sessionUser });
  } catch (err) {
    return safeApiError(err, "OTP authentication failed.", 500);
  }
}
