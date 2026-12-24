import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import {
  decryptSensitiveSecret,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";
import { verifyTotpCode } from "@/lib/totp";

const disableSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  code: z.string().trim().min(4).max(32).optional(),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  const rl = checkRateLimit(
    req,
    { bucket: "2fa-disable", limit: 8, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = disableSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Reauthentication required." }, { status: 400 });
    }

    const dbUser = await db.user.findUnique({
      where: { id: user.id },
      include: { twoFactor: true },
    });
    if (!dbUser || !dbUser.twoFactor?.enabled) {
      return Response.json({ disabled: true });
    }

    let reauthenticated = false;
    if (
      parsed.data.password &&
      dbUser.passwordHash &&
      verifyPassword(parsed.data.password, dbUser.passwordHash)
    ) {
      reauthenticated = true;
    } else if (parsed.data.code && dbUser.twoFactor.totpSecretEncrypted) {
      const secret = decryptSensitiveSecret(dbUser.twoFactor.totpSecretEncrypted);
      reauthenticated = verifyTotpCode(secret, parsed.data.code);
    }

    if (!reauthenticated) {
      return Response.json(
        { error: "Provide your current password or a valid 2FA code to disable 2FA." },
        { status: 403 }
      );
    }

    await db.$transaction(async (tx) => {
      await tx.twoFactorSetting.update({
        where: { userId: user.id },
        data: {
          enabled: false,
          totpSecretEncrypted: null,
          emailOtpEnabled: false,
        },
      });
      await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    });

    await writeAuditLog({
      userId: user.id,
      event: "2fa_disabled",
      detail: "Disabled two-factor authentication",
      req,
    });

    return Response.json({ disabled: true });
  } catch (err) {
    return safeApiError(err, "Failed to disable 2FA.", 500);
  }
}
