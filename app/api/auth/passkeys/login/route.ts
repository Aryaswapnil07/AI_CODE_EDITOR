import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  generateOpaqueToken,
  getRequestOrigin,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { ensureUserBootstrapRecords, issueUserSession } from "@/lib/sessionManager";
import { verifyWebAuthnAssertion } from "@/lib/webauthn";

const finishLoginSchema = z.object({
  challengeToken: z.string().min(16).max(256),
  credentialId: z.string().min(8).max(512),
  clientDataJSON: z.string().min(10).max(8_192),
  authenticatorData: z.string().min(10).max(8_192),
  signature: z.string().min(10).max(8_192),
  rememberDevice: z.boolean().optional().default(true),
});

export async function GET(req: Request) {
  await connection();
  const origin = getRequestOrigin(req);
  const rpId = new URL(origin).hostname;
  const challenge = generateOpaqueToken(32);

  await db.authToken.create({
    data: {
      email: "passkey-login",
      type: "webauthn_auth",
      tokenHash: hashSecretToken(`webauthn_auth:${challenge}`),
      meta: JSON.stringify({ challenge, origin, rpId }),
      expiresAt: new Date(Date.now() + 5 * 60_000),
    },
  });

  return Response.json(
    {
      challenge,
      rpId,
      timeout: 60_000,
      userVerification: "preferred",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const rl = checkRateLimit(req, {
    bucket: "passkey-login",
    limit: 12,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 32 * 1024);
    if (!body.ok) return body.response;
    const parsed = finishLoginSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json({ error: "Invalid passkey assertion." }, { status: 400 });
    }

    const tokenHash = hashSecretToken(
      `webauthn_auth:${parsed.data.challengeToken}`
    );
    const challengeRow = await db.authToken.findUnique({ where: { tokenHash } });
    if (
      !challengeRow ||
      challengeRow.type !== "webauthn_auth" ||
      challengeRow.usedAt ||
      challengeRow.expiresAt.getTime() < Date.now()
    ) {
      return Response.json({ error: "Passkey login challenge expired." }, { status: 401 });
    }

    const passkey = await db.passkey.findUnique({
      where: { credentialId: parsed.data.credentialId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            username: true,
            role: true,
            deletedAt: true,
          },
        },
      },
    });
    if (!passkey || passkey.user.deletedAt) {
      return Response.json({ error: "Passkey not recognized." }, { status: 401 });
    }

    const meta = JSON.parse(challengeRow.meta) as {
      challenge: string;
      origin: string;
      rpId: string;
    };

    const result = verifyWebAuthnAssertion({
      clientDataJSON: parsed.data.clientDataJSON,
      authenticatorData: parsed.data.authenticatorData,
      signature: parsed.data.signature,
      expectedChallenge: meta.challenge,
      expectedOrigin: meta.origin,
      expectedRpId: meta.rpId,
      storedPublicKeySpki: passkey.publicKey,
      previousCounter: passkey.counter,
    });

    await db.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: challengeRow.id },
        data: { usedAt: new Date() },
      });
      await tx.passkey.update({
        where: { id: passkey.id },
        data: {
          counter: Math.max(passkey.counter, result.counter),
          lastUsedAt: new Date(),
        },
      });
    });

    await ensureUserBootstrapRecords(passkey.user.id, {
      displayName: passkey.user.name,
    });
    const { sessionUser } = await issueUserSession({
      req,
      user: passkey.user,
      rememberDevice: parsed.data.rememberDevice,
      method: "passkey",
    });

    return Response.json(
      { user: sessionUser },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Passkey authentication failed.", 401);
  }
}
