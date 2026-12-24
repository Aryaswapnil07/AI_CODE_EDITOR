import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { buildSessionCookieOptions, getSessionUser } from "@/lib/auth";
import {
  generateOpaqueToken,
  getAuthSecret,
  getRequestOrigin,
  verifySameOrigin,
} from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { buildOAuthAuthorizeRequest, isOAuthProviderId } from "@/lib/oauth";
import { writeAuditLog } from "@/lib/sessionManager";

const OAUTH_STATE_COOKIE = "aethercode_oauth_state";

function signOAuthStatePayload(payload: object): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getAuthSecret())
    .update(`oauth:${b64}`)
    .digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyOAuthStateCookie(raw: string): {
  provider: string;
  state: string;
  codeVerifier: string;
  linkUserId?: string;
  exp: number;
} | null {
  const [b64, sig] = raw.split(".");
  if (!b64 || !sig) return null;
  const expected = createHmac("sha256", getAuthSecret())
    .update(`oauth:${b64}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as {
      provider?: string;
      state?: string;
      codeVerifier?: string;
      linkUserId?: string;
      exp?: number;
    };
    if (
      !parsed.provider ||
      !parsed.state ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {
      provider: parsed.provider,
      state: parsed.state,
      codeVerifier: parsed.codeVerifier ?? "",
      linkUserId: parsed.linkUserId,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  if (!isOAuthProviderId(provider)) {
    return Response.redirect(new URL("/login?error=unsupported_provider", req.url));
  }

  const origin = getRequestOrigin(req);
  const redirectUri = `${origin}/api/auth/oauth/${provider}/callback`;
  const state = generateOpaqueToken(24);
  const authReq = buildOAuthAuthorizeRequest({
    provider,
    redirectUri,
    state,
  });

  if (!authReq) {
    return Response.redirect(
      new URL(`/login?error=provider_unconfigured&provider=${provider}`, req.url)
    );
  }

  const user = await getSessionUser();
  const signedCookie = signOAuthStatePayload({
    provider,
    state,
    codeVerifier: authReq.codeVerifier,
    linkUserId: user?.id,
    exp: Date.now() + 10 * 60_000,
  });

  const cookieStore = await cookies();
  cookieStore.set(
    OAUTH_STATE_COOKIE,
    signedCookie,
    await buildSessionCookieOptions(req, 600)
  );

  return Response.redirect(authReq.url);
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const { provider } = await params;
  if (!isOAuthProviderId(provider)) {
    return Response.json({ error: "Invalid OAuth provider." }, { status: 400 });
  }

  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: {
      passwordHash: true,
      oauthAccounts: { select: { id: true, provider: true } },
      passkeys: { select: { id: true } },
    },
  });
  if (!dbUser) {
    return Response.json({ error: "Account not found." }, { status: 404 });
  }

  const hasMatching = dbUser.oauthAccounts.some((a) => a.provider === provider);
  if (!hasMatching) {
    return Response.json({ error: "Provider not linked." }, { status: 404 });
  }

  const remainingMethods =
    (dbUser.passwordHash ? 1 : 0) +
    dbUser.passkeys.length +
    dbUser.oauthAccounts.filter((a) => a.provider !== provider).length;

  if (remainingMethods === 0) {
    return Response.json(
      {
        error:
          "Set a password or add another login method before disconnecting your only sign-in provider.",
      },
      { status: 400 }
    );
  }

  await db.oAuthAccount.deleteMany({
    where: { userId: user.id, provider },
  });

  await writeAuditLog({
    userId: user.id,
    event: "oauth_unlinked",
    detail: `Unlinked ${provider} account`,
    req,
  });

  return Response.json({ unlinked: true, provider });
}
