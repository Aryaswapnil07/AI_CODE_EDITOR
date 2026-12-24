import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import {
  generateOpaqueToken,
  getRequestOrigin,
  hashSecretToken,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { writeAuditLog } from "@/lib/sessionManager";
import { verifyWebAuthnRegistration } from "@/lib/webauthn";

const finishRegSchema = z.object({
  challengeToken: z.string().min(16).max(256),
  deviceName: z.string().trim().min(1).max(64).default("Passkey"),
  clientDataJSON: z.string().min(10).max(8_192),
  attestationObject: z.string().min(10).max(32_768),
  transports: z.array(z.string().max(32)).max(8).optional().default([]),
});

export async function GET(req: Request) {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const origin = getRequestOrigin(req);
  const rpId = new URL(origin).hostname;
  const challenge = generateOpaqueToken(32);

  await db.authToken.create({
    data: {
      userId: user.id,
      email: user.email,
      type: "webauthn_reg",
      tokenHash: hashSecretToken(`webauthn_reg:${challenge}`),
      meta: JSON.stringify({ challenge, origin, rpId }),
      expiresAt: new Date(Date.now() + 5 * 60_000),
    },
  });

  const existingPasskeys = await db.passkey.findMany({
    where: { userId: user.id },
    select: { credentialId: true },
  });

  return Response.json(
    {
      challenge,
      rp: { name: "AetherCode IDE", id: rpId },
      user: {
        id: Buffer.from(user.id, "utf8").toString("base64url"),
        name: user.email,
        displayName: user.name || user.username || user.email,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      timeout: 60_000,
      attestation: "none",
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      excludeCredentials: existingPasskeys.map((p) => ({
        type: "public-key",
        id: p.credentialId,
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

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
    { bucket: "passkey-register", limit: 10, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 64 * 1024);
    if (!body.ok) return body.response;
    const parsed = finishRegSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid passkey payload." },
        { status: 400 }
      );
    }

    const tokenHash = hashSecretToken(
      `webauthn_reg:${parsed.data.challengeToken}`
    );
    const challengeRow = await db.authToken.findUnique({ where: { tokenHash } });
    if (
      !challengeRow ||
      challengeRow.type !== "webauthn_reg" ||
      challengeRow.userId !== user.id ||
      challengeRow.usedAt ||
      challengeRow.expiresAt.getTime() < Date.now()
    ) {
      return Response.json(
        { error: "Passkey registration challenge expired." },
        { status: 400 }
      );
    }

    const meta = JSON.parse(challengeRow.meta) as {
      challenge: string;
      origin: string;
      rpId: string;
    };

    const verified = verifyWebAuthnRegistration({
      clientDataJSON: parsed.data.clientDataJSON,
      attestationObject: parsed.data.attestationObject,
      expectedChallenge: meta.challenge,
      expectedOrigin: meta.origin,
      expectedRpId: meta.rpId,
    });

    await db.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: challengeRow.id },
        data: { usedAt: new Date() },
      });
      await tx.passkey.create({
        data: {
          userId: user.id,
          credentialId: verified.credentialId,
          publicKey: verified.publicKeySpki,
          algorithm: verified.algorithm,
          counter: verified.counter,
          transports: JSON.stringify(parsed.data.transports),
          deviceName: parsed.data.deviceName,
          backedUp: verified.backedUp,
        },
      });
    });

    await writeAuditLog({
      userId: user.id,
      event: "passkey_registered",
      detail: `Added passkey "${parsed.data.deviceName}"`,
      req,
    });

    return Response.json(
      { registered: true, credentialId: verified.credentialId },
      { status: 201 }
    );
  } catch (err) {
    return safeApiError(err, "Passkey registration failed.", 400);
  }
}
