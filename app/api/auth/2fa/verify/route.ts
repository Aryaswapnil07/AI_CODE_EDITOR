import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import {
  decryptSensitiveSecret,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { issueUserSession, writeAuditLog } from "@/lib/sessionManager";
import {
  generateRecoveryCodes,
  normalizeRecoveryCode,
  verifyTotpCode,
} from "@/lib/totp";

const verifySchema = z.object({
  code: z.string().trim().min(4).max(32),
  challengeToken: z.string().min(16).max(256).optional(),
  method: z.enum(["totp", "email_otp", "recovery_code"]).default("totp"),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "2fa-verify",
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = verifySchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid 2FA verification code." }, { status: 400 });
    }

    // Flow A: completing pending login challenge
    if (parsed.data.challengeToken) {
      const challengeHash = hashSecretToken(
        `2fa_challenge:${parsed.data.challengeToken}`
      );
      const challengeRow = await db.authToken.findUnique({
        where: { tokenHash: challengeHash },
      });
      if (
        !challengeRow ||
        challengeRow.type !== "two_factor_challenge" ||
        challengeRow.usedAt ||
        challengeRow.expiresAt.getTime() < Date.now() ||
        !challengeRow.userId
      ) {
        return Response.json(
          { error: "Two-factor challenge is invalid or expired." },
          { status: 401 }
        );
      }

      const user = await db.user.findUnique({
        where: { id: challengeRow.userId },
        include: { twoFactor: true },
      });
      if (!user || user.deletedAt || !user.twoFactor?.enabled) {
        return Response.json({ error: "Invalid 2FA state." }, { status: 401 });
      }

      let verified = false;
      if (parsed.data.method === "totp" && user.twoFactor.totpSecretEncrypted) {
        const secret = decryptSensitiveSecret(user.twoFactor.totpSecretEncrypted);
        verified = verifyTotpCode(secret, parsed.data.code);
      } else if (parsed.data.method === "email_otp") {
        const otpHash = hashSecretToken(
          `email_otp:${user.id}:${parsed.data.code.trim()}`
        );
        const otpRow = await db.authToken.findUnique({
          where: { tokenHash: otpHash },
        });
        if (
          otpRow &&
          otpRow.type === "email_otp" &&
          !otpRow.usedAt &&
          otpRow.expiresAt.getTime() >= Date.now()
        ) {
          await db.authToken.update({
            where: { id: otpRow.id },
            data: { usedAt: new Date() },
          });
          verified = true;
        }
      } else if (parsed.data.method === "recovery_code") {
        const codeHash = hashSecretToken(
          `recovery:${normalizeRecoveryCode(parsed.data.code)}`
        );
        const rc = await db.recoveryCode.findFirst({
          where: { userId: user.id, codeHash, usedAt: null },
        });
        if (rc) {
          await db.recoveryCode.update({
            where: { id: rc.id },
            data: { usedAt: new Date() },
          });
          verified = true;
        }
      }

      if (!verified) {
        return Response.json({ error: "Invalid verification code." }, { status: 401 });
      }

      await db.authToken.update({
        where: { id: challengeRow.id },
        data: { usedAt: new Date() },
      });

      const meta = JSON.parse(challengeRow.meta || "{}") as {
        rememberDevice?: boolean;
      };
      const { sessionUser } = await issueUserSession({
        req,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          username: user.username,
          role: user.role,
        },
        rememberDevice: Boolean(meta.rememberDevice),
        method: `password+${parsed.data.method}`,
      });

      return Response.json(
        { user: sessionUser, verified: true },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // Flow B: verifying & activating TOTP setup for signed-in user
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    const tf = await db.twoFactorSetting.findUnique({
      where: { userId: sessionUser.id },
    });
    if (!tf?.totpSecretEncrypted) {
      return Response.json(
        { error: "Start 2FA setup before verifying a code." },
        { status: 400 }
      );
    }

    const secret = decryptSensitiveSecret(tf.totpSecretEncrypted);
    if (!verifyTotpCode(secret, parsed.data.code)) {
      return Response.json(
        { error: "Authenticator code does not match. Check device clock and try again." },
        { status: 400 }
      );
    }

    const generatedCodes = generateRecoveryCodes(8);
    await db.$transaction(async (tx) => {
      await tx.twoFactorSetting.update({
        where: { userId: sessionUser.id },
        data: { enabled: true, verifiedAt: new Date() },
      });
      await tx.recoveryCode.deleteMany({ where: { userId: sessionUser.id } });
      for (const c of generatedCodes) {
        await tx.recoveryCode.create({
          data: { userId: sessionUser.id, codeHash: c.hash },
        });
      }
    });

    await writeAuditLog({
      userId: sessionUser.id,
      event: "2fa_enabled",
      detail: "Activated TOTP two-factor authentication",
      req,
    });

    return Response.json(
      {
        enabled: true,
        recoveryCodes: generatedCodes.map((c) => c.plain),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to verify 2FA code.", 500);
  }
}
