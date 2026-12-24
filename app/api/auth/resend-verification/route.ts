import { getSessionUser } from "@/lib/auth";
import {
  generateOpaqueToken,
  getRequestOrigin,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "@/lib/mailer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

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
    { bucket: "resend-verify", limit: 4, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  if (!isEmailDeliveryConfigured()) {
    return Response.json(
      {
        error:
          "Email delivery is not configured on this server (RESEND_API_KEY missing).",
      },
      { status: 503 }
    );
  }

  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { id: true, email: true, emailVerifiedAt: true },
  });
  if (!dbUser) {
    return Response.json({ error: "Account not found." }, { status: 404 });
  }
  if (dbUser.emailVerifiedAt) {
    return Response.json({ alreadyVerified: true });
  }

  const plain = generateOpaqueToken(32);
  await db.authToken.create({
    data: {
      userId: dbUser.id,
      email: dbUser.email,
      type: "verify_email",
      tokenHash: hashSecretToken(`verify_email:${plain}`),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  const url = `${getRequestOrigin(req)}/verify-email?token=${encodeURIComponent(plain)}`;
  const sent = await sendTransactionalEmail({
    to: dbUser.email,
    subject: "Verify your AetherCode email address",
    text: `Click to verify your email address: ${url}`,
    html: `<p><a href="${url}">Verify your AetherCode email address</a></p>`,
  });

  if (!sent.delivered) {
    return Response.json(
      { error: sent.reason ?? "Failed to send verification email." },
      { status: 502 }
    );
  }

  return Response.json({ sent: true });
}
