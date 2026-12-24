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
import { ensureUserBootstrapRecords, issueUserSession } from "@/lib/sessionManager";

const magicSchema = z.object({
  email: z.string().trim().email().max(160),
});

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "magic-link",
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
          "Magic link login requires RESEND_API_KEY to be configured on the server.",
      },
      { status: 503 }
    );
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = magicSchema.safeParse(body.data);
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
          type: "magic_link",
          tokenHash: hashSecretToken(`magic_link:${plain}`),
          expiresAt: new Date(Date.now() + 15 * 60_000),
        },
      });
      const url = `${getRequestOrigin(req)}/api/auth/magic-link?token=${encodeURIComponent(plain)}`;
      await sendTransactionalEmail({
        to: user.email,
        subject: "Sign in to AetherCode IDE",
        text: `Click to sign in (valid 15 minutes): ${url}`,
        html: `<p><a href="${url}">Click here to sign in to AetherCode IDE</a></p>`,
      });
    }

    return Response.json({
      ok: true,
      message: "If an account exists for that email, a sign-in link has been sent.",
    });
  } catch (err) {
    return safeApiError(err, "Failed to issue magic link.", 500);
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  if (!token || token.length < 16) {
    return Response.redirect(new URL("/login?error=invalid_magic_link", req.url));
  }

  const tokenHash = hashSecretToken(`magic_link:${token}`);
  const row = await db.authToken.findUnique({ where: { tokenHash } });
  if (
    !row ||
    row.type !== "magic_link" ||
    row.usedAt ||
    row.expiresAt.getTime() < Date.now() ||
    !row.userId
  ) {
    return Response.redirect(new URL("/login?error=expired_magic_link", req.url));
  }

  const user = await db.user.findUnique({
    where: { id: row.userId },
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
  if (!user || user.deletedAt) {
    return Response.redirect(new URL("/login?error=account_unavailable", req.url));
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
  await issueUserSession({ req, user, method: "magic_link" });
  return Response.redirect(new URL("/dashboard", req.url));
}
