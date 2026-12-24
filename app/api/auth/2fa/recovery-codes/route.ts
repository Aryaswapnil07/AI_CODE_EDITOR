import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";
import { generateRecoveryCodes } from "@/lib/totp";

const regenSchema = z.object({
  password: z.string().min(1).max(128).optional(),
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
    { bucket: "2fa-recovery", limit: 6, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 4 * 1024);
    if (!body.ok) return body.response;
    const parsed = regenSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid request." }, { status: 400 });
    }

    const dbUser = await db.user.findUnique({
      where: { id: user.id },
      include: { twoFactor: true },
    });
    if (!dbUser?.twoFactor?.enabled) {
      return Response.json(
        { error: "Enable 2FA before regenerating recovery codes." },
        { status: 400 }
      );
    }

    if (dbUser.passwordHash) {
      if (
        !parsed.data.password ||
        !verifyPassword(parsed.data.password, dbUser.passwordHash)
      ) {
        return Response.json(
          { error: "Current password confirmation required." },
          { status: 403 }
        );
      }
    }

    const nextCodes = generateRecoveryCodes(8);
    await db.$transaction(async (tx) => {
      await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
      for (const c of nextCodes) {
        await tx.recoveryCode.create({
          data: { userId: user.id, codeHash: c.hash },
        });
      }
    });

    await writeAuditLog({
      userId: user.id,
      event: "recovery_codes_regenerated",
      detail: "Regenerated 8 single-use 2FA recovery codes",
      req,
    });

    return Response.json(
      { recoveryCodes: nextCodes.map((c) => c.plain) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to regenerate recovery codes.", 500);
  }
}
