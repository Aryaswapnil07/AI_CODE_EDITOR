import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { encryptSensitiveSecret, verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { buildOtpAuthUri, generateTotpSecret } from "@/lib/totp";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

const enableSchema = z.object({
  emailOtpEnabled: z.boolean().optional().default(false),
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
    { bucket: "2fa-enable", limit: 10, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 4 * 1024);
    if (!body.ok) return body.response;
    const parsed = enableSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid 2FA setup request." }, { status: 400 });
    }

    const secret = generateTotpSecret(20);
    const encrypted = encryptSensitiveSecret(secret);

    await db.twoFactorSetting.upsert({
      where: { userId: user.id },
      update: {
        totpSecretEncrypted: encrypted,
        emailOtpEnabled: parsed.data.emailOtpEnabled,
      },
      create: {
        userId: user.id,
        enabled: false,
        totpSecretEncrypted: encrypted,
        emailOtpEnabled: parsed.data.emailOtpEnabled,
      },
    });

    const otpauthUri = buildOtpAuthUri({ secret, email: user.email });
    return Response.json(
      {
        secret,
        otpauthUri,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to initialize 2FA setup.", 500);
  }
}
