import { cookies } from "next/headers";
import { getRequestOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import {
  exchangeOAuthCodeForIdentity,
  isOAuthProviderId,
} from "@/lib/oauth";
import {
  ensureUserBootstrapRecords,
  issueUserSession,
  writeAuditLog,
} from "@/lib/sessionManager";
import { verifyOAuthStateCookie } from "../route";

const OAUTH_STATE_COOKIE = "aethercode_oauth_state";

async function handleOAuthCallback(
  req: Request,
  providerRaw: string,
  code: string | null,
  state: string | null
) {
  if (!isOAuthProviderId(providerRaw)) {
    return Response.redirect(new URL("/login?error=unsupported_provider", req.url));
  }

  const cookieStore = await cookies();
  const stateCookie = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(OAUTH_STATE_COOKIE);

  if (!code || !state || !stateCookie) {
    return Response.redirect(new URL("/login?error=oauth_state_missing", req.url));
  }

  const saved = verifyOAuthStateCookie(stateCookie);
  if (!saved || saved.provider !== providerRaw || saved.state !== state) {
    return Response.redirect(new URL("/login?error=oauth_state_invalid", req.url));
  }

  try {
    const origin = getRequestOrigin(req);
    const redirectUri = `${origin}/api/auth/oauth/${providerRaw}/callback`;
    const identity = await exchangeOAuthCodeForIdentity({
      provider: providerRaw,
      code,
      redirectUri,
      codeVerifier: saved.codeVerifier,
    });

    // Flow A: Linking provider to an already-signed-in account
    if (saved.linkUserId) {
      const existingProviderOwner = await db.oAuthAccount.findUnique({
        where: {
          provider_providerAccountId: {
            provider: providerRaw,
            providerAccountId: identity.providerAccountId,
          },
        },
        select: { userId: true },
      });

      if (
        existingProviderOwner &&
        existingProviderOwner.userId !== saved.linkUserId
      ) {
        return Response.redirect(
          new URL("/settings/connected-accounts?error=already_linked_elsewhere", req.url)
        );
      }

      await db.oAuthAccount.upsert({
        where: {
          provider_providerAccountId: {
            provider: providerRaw,
            providerAccountId: identity.providerAccountId,
          },
        },
        update: {
          email: identity.email,
          displayName: identity.displayName,
          avatarUrl: identity.avatarUrl,
        },
        create: {
          userId: saved.linkUserId,
          provider: providerRaw,
          providerAccountId: identity.providerAccountId,
          email: identity.email,
          displayName: identity.displayName,
          avatarUrl: identity.avatarUrl,
        },
      });

      await writeAuditLog({
        userId: saved.linkUserId,
        event: "oauth_linked",
        detail: `Connected ${providerRaw}`,
        req,
      });

      return Response.redirect(
        new URL("/settings/connected-accounts?linked=" + providerRaw, req.url)
      );
    }

    // Flow B: Sign in / register via OAuth
    const existingAccount = await db.oAuthAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider: providerRaw,
          providerAccountId: identity.providerAccountId,
        },
      },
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

    if (existingAccount) {
      if (existingAccount.user.deletedAt) {
        return Response.redirect(new URL("/login?error=account_deleted", req.url));
      }
      await issueUserSession({
        req,
        user: existingAccount.user,
        rememberDevice: true,
        method: `oauth:${providerRaw}`,
      });
      return Response.redirect(new URL("/dashboard", req.url));
    }

    if (!identity.email) {
      return Response.redirect(
        new URL("/login?error=oauth_email_required", req.url)
      );
    }

    // Auto-match existing user ONLY when provider verified email ownership
    let targetUser = identity.emailVerified
      ? await db.user.findUnique({
          where: { email: identity.email },
          select: {
            id: true,
            email: true,
            name: true,
            username: true,
            role: true,
            deletedAt: true,
            emailVerifiedAt: true,
          },
        })
      : null;

    if (targetUser) {
      if (targetUser.deletedAt) {
        return Response.redirect(new URL("/login?error=account_deleted", req.url));
      }
      await db.oAuthAccount.create({
        data: {
          userId: targetUser.id,
          provider: providerRaw,
          providerAccountId: identity.providerAccountId,
          email: identity.email,
          displayName: identity.displayName,
          avatarUrl: identity.avatarUrl,
        },
      });
      if (!targetUser.emailVerifiedAt && identity.emailVerified) {
        await db.user.update({
          where: { id: targetUser.id },
          data: { emailVerifiedAt: new Date() },
        });
      }
    } else {
      const collision = await db.user.findUnique({
        where: { email: identity.email },
        select: { id: true },
      });
      if (collision) {
        return Response.redirect(
          new URL("/login?error=unverified_email_collision", req.url)
        );
      }

      targetUser = await db.user.create({
        data: {
          email: identity.email,
          name: identity.displayName ?? identity.email.split("@")[0],
          emailVerifiedAt: identity.emailVerified ? new Date() : null,
          oauthAccounts: {
            create: {
              provider: providerRaw,
              providerAccountId: identity.providerAccountId,
              email: identity.email,
              displayName: identity.displayName,
              avatarUrl: identity.avatarUrl,
            },
          },
        },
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

      await ensureUserBootstrapRecords(targetUser.id, {
        displayName: targetUser.name,
        avatarUrl: identity.avatarUrl,
      });
    }

    await issueUserSession({
      req,
      user: targetUser,
      rememberDevice: true,
      method: `oauth:${providerRaw}`,
    });

    const prof = await db.userProfile.findUnique({
      where: { userId: targetUser.id },
      select: { onboardingCompleted: true },
    });

    return Response.redirect(
      new URL(prof?.onboardingCompleted ? "/dashboard" : "/onboarding", req.url)
    );
  } catch {
    return Response.redirect(new URL("/login?error=oauth_exchange_failed", req.url));
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const url = new URL(req.url);
  return await handleOAuthCallback(
    req,
    provider,
    url.searchParams.get("code"),
    url.searchParams.get("state")
  );
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const form = await req.formData().catch(() => null);
  const code = form?.get("code");
  const state = form?.get("state");
  return await handleOAuthCallback(
    req,
    provider,
    typeof code === "string" ? code : null,
    typeof state === "string" ? state : null
  );
}
