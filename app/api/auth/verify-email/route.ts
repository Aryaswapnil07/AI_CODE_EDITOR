import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { hashSecretToken, verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";

const verifyEmailSchema = z.object({
  token: z.string().min(16).max(256),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "verify-email",
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = verifyEmailSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid verification token." }, { status: 400 });
    }

    const tokenHash = hashSecretToken(`verify_email:${parsed.data.token}`);
    const row = await db.authToken.findUnique({ where: { tokenHash } });
    if (
      !row ||
      row.type !== "verify_email" ||
      row.usedAt ||
      row.expiresAt.getTime() < Date.now() ||
      !row.userId
    ) {
      return Response.json(
        { error: "Verification link is invalid or has expired." },
        { status: 400 }
      );
    }

    const uid = row.userId;
    await db.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: row.id },
        data: { usedAt: new Date() },
      });
      await tx.user.update({
        where: { id: uid },
        data: { emailVerifiedAt: new Date() },
      });
    });

    await writeAuditLog({
      userId: row.userId,
      event: "email_verified",
      detail: `Verified ${row.email}`,
      req,
    });

    return Response.json({ verified: true, email: row.email });
  } catch (err) {
    return safeApiError(err, "Email verification failed.", 500);
  }
}
