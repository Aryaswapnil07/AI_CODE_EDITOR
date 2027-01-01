import { z } from "zod";
import { recordAnalyticsEvent } from "@/lib/analytics";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { hashPassword } from "@/lib/auth";
import {
  generateOpaqueToken,
  getRequestOrigin,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "@/lib/mailer";
import {
  evaluatePasswordStrength,
  validateUsername,
} from "@/lib/passwordStrength";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import {
  ensureUserBootstrapRecords,
  issueUserSession,
  writeAuditLog,
} from "@/lib/sessionManager";

const registerSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required").max(80),
  username: z.string().trim().min(3).max(30),
  email: z.string().trim().email("Valid email required").max(160),
  password: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
  acceptTerms: z.literal(true, {
    error: "You must accept the Terms of Service and Privacy Policy.",
  }),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const rl = checkRateLimit(req, {
    bucket: "auth-register",
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 16 * 1024);
    if (!body.ok) return body.response;

    const parsed = registerSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid registration details." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const usernameCheck = validateUsername(parsed.data.username);
    if (!usernameCheck.valid) {
      return Response.json(
        { error: usernameCheck.error ?? "Invalid username." },
        { status: 400 }
      );
    }

    if (parsed.data.password !== parsed.data.confirmPassword) {
      return Response.json(
        { error: "Passwords do not match." },
        { status: 400 }
      );
    }

    const strength = evaluatePasswordStrength(parsed.data.password, email);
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

    const [existingEmail, existingUsername] = await Promise.all([
      db.user.findUnique({ where: { email }, select: { id: true } }),
      db.user.findUnique({
        where: { username: usernameCheck.normalized },
        select: { id: true },
      }),
    ]);

    if (existingEmail) {
      return Response.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }
    if (existingUsername) {
      return Response.json(
        { error: "That username is already taken." },
        { status: 409 }
      );
    }

    const pwdHash = hashPassword(parsed.data.password);
    const created = await db.user.create({
      data: {
        email,
        username: usernameCheck.normalized,
        name: parsed.data.fullName,
        passwordHash: pwdHash,
        passwordUpdatedAt: new Date(),
      },
      select: {
        id: true,
        email: true,
        name: true,
        username: true,
        role: true,
      },
    });

    await db.passwordHistory.create({
      data: { userId: created.id, passwordHash: pwdHash },
    });

    await ensureUserBootstrapRecords(created.id, {
      displayName: parsed.data.fullName,
    });

    let verificationSent = false;
    if (isEmailDeliveryConfigured()) {
      const plainVerify = generateOpaqueToken(32);
      await db.authToken.create({
        data: {
          userId: created.id,
          email,
          type: "verify_email",
          tokenHash: hashSecretToken(`verify_email:${plainVerify}`),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      const verifyUrl = `${getRequestOrigin(req)}/verify-email?token=${encodeURIComponent(plainVerify)}`;
      const mailRes = await sendTransactionalEmail({
        to: email,
        subject: "Verify your AetherCode email",
        text: `Verify your email address by opening: ${verifyUrl}`,
        html: `<p>Welcome to AetherCode IDE!</p><p><a href="${verifyUrl}">Verify your email address</a></p>`,
      });
      verificationSent = mailRes.delivered;
    }

    const { sessionUser } = await issueUserSession({
      req,
      user: created,
      method: "password",
    });

    await writeAuditLog({
      userId: created.id,
      event: "account_registered",
      detail: `Registered username @${created.username}`,
      req,
    });

    await recordAnalyticsEvent({
      userId: created.id,
      event: "signup_completed",
      meta: { method: "password" },
    });

    return Response.json(
      {
        user: sessionUser,
        verificationSent,
        emailDeliveryConfigured: isEmailDeliveryConfigured(),
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Registration failed.", 500);
  }
}
