import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { verifyPassword } from "@/lib/auth";
import {
  generateNumericOtp,
  generateOpaqueToken,
  hashSecretToken,
  parseDeviceInfo,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "@/lib/mailer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import {
  ensureUserBootstrapRecords,
  isBruteForceBlocked,
  issueUserSession,
  recordLoginAttempt,
} from "@/lib/sessionManager";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Email or username required").max(160),
  password: z.string().min(1).max(128),
  rememberDevice: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const rl = checkRateLimit(req, {
    bucket: "auth-login",
    limit: 15,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 16 * 1024);
    if (!body.ok) return body.response;

    const parsed = loginSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid login payload." },
        { status: 400 }
      );
    }

    const rawId = parsed.data.identifier.toLowerCase().trim();
    const device = parseDeviceInfo(req);
    const bf = await isBruteForceBlocked(rawId, device.ipHash);
    if (bf.blocked) {
      return Response.json(
        { error: "Too many failed login attempts. Try again in a few minutes." },
        {
          status: 429,
          headers: { "Retry-After": String(bf.retryAfterSeconds) },
        }
      );
    }

    const isEmail = rawId.includes("@");
    const user = await db.user.findFirst({
      where: isEmail ? { email: rawId } : { username: rawId },
      include: {
        twoFactor: true,
      },
    });

    if (
      !user ||
      user.deletedAt ||
      !user.passwordHash ||
      !verifyPassword(parsed.data.password, user.passwordHash)
    ) {
      await recordLoginAttempt({
        req,
        userId: user?.id ?? null,
        email: user?.email ?? rawId,
        method: "password",
        success: false,
        reason: "invalid_credentials",
      });
      return Response.json(
        { error: "Invalid email/username or password." },
        { status: 401 }
      );
    }

    await ensureUserBootstrapRecords(user.id, { displayName: user.name });

    // Enforce 2FA challenge if enabled for this account
    if (user.twoFactor?.enabled) {
      const challengePlain = generateOpaqueToken(32);
      const methods: string[] = [];
      if (user.twoFactor.totpSecretEncrypted) methods.push("totp");
      if (user.twoFactor.emailOtpEnabled && isEmailDeliveryConfigured()) {
        methods.push("email_otp");
        const otp = generateNumericOtp(6);
        await db.authToken.create({
          data: {
            userId: user.id,
            email: user.email,
            type: "email_otp",
            tokenHash: hashSecretToken(`email_otp:${user.id}:${otp}`),
            expiresAt: new Date(Date.now() + 10 * 60_000),
          },
        });
        await sendTransactionalEmail({
          to: user.email,
          subject: "Your AetherCode 2FA verification code",
          text: `Your one-time verification code is: ${otp} (expires in 10 minutes).`,
          html: `<p>Your AetherCode 2FA verification code is:</p><h2>${otp}</h2><p>This code expires in 10 minutes.</p>`,
        });
      }
      methods.push("recovery_code");

      await db.authToken.create({
        data: {
          userId: user.id,
          email: user.email,
          type: "two_factor_challenge",
          tokenHash: hashSecretToken(`2fa_challenge:${challengePlain}`),
          meta: JSON.stringify({
            rememberDevice: parsed.data.rememberDevice,
            method: "password",
          }),
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      });

      return Response.json(
        {
          requiresTwoFactor: true,
          challengeToken: challengePlain,
          methods,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { sessionUser } = await issueUserSession({
      req,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        username: user.username,
        role: user.role,
      },
      rememberDevice: parsed.data.rememberDevice,
      method: "password",
    });

    const profile = await db.userProfile.findUnique({
      where: { userId: user.id },
      select: { onboardingCompleted: true },
    });

    return Response.json(
      {
        user: sessionUser,
        onboardingCompleted: profile?.onboardingCompleted ?? true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Authentication failed.", 500);
  }
}
