import { createHash, randomBytes } from "node:crypto";

export type OAuthProviderId =
  | "google"
  | "github"
  | "microsoft"
  | "apple"
  | "discord"
  | "gitlab";

export interface OAuthProviderMeta {
  id: OAuthProviderId;
  name: string;
  configured: boolean;
}

export interface NormalizedOAuthIdentity {
  provider: OAuthProviderId;
  providerAccountId: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  avatarUrl: string | null;
}

interface ProviderConfig {
  id: OAuthProviderId;
  name: string;
  clientId?: string;
  clientSecret?: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  supportsPkce: boolean;
}

function getProviderConfigs(): Record<OAuthProviderId, ProviderConfig> {
  return {
    google: {
      id: "google",
      name: "Google",
      clientId: process.env.GOOGLE_CLIENT_ID?.trim(),
      clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim(),
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      scopes: ["openid", "email", "profile"],
      supportsPkce: true,
    },
    github: {
      id: "github",
      name: "GitHub",
      clientId: process.env.GITHUB_CLIENT_ID?.trim(),
      clientSecret: process.env.GITHUB_CLIENT_SECRET?.trim(),
      authorizeUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      scopes: ["read:user", "user:email"],
      supportsPkce: true,
    },
    microsoft: {
      id: "microsoft",
      name: "Microsoft",
      clientId: process.env.MICROSOFT_CLIENT_ID?.trim(),
      clientSecret: process.env.MICROSOFT_CLIENT_SECRET?.trim(),
      authorizeUrl:
        "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
      scopes: ["openid", "email", "profile", "User.Read"],
      supportsPkce: true,
    },
    apple: {
      id: "apple",
      name: "Apple",
      clientId: process.env.APPLE_CLIENT_ID?.trim(),
      clientSecret: process.env.APPLE_CLIENT_SECRET?.trim(),
      authorizeUrl: "https://appleid.apple.com/auth/authorize",
      tokenUrl: "https://appleid.apple.com/auth/token",
      scopes: ["name", "email"],
      supportsPkce: false,
    },
    discord: {
      id: "discord",
      name: "Discord",
      clientId: process.env.DISCORD_CLIENT_ID?.trim(),
      clientSecret: process.env.DISCORD_CLIENT_SECRET?.trim(),
      authorizeUrl: "https://discord.com/oauth2/authorize",
      tokenUrl: "https://discord.com/api/oauth2/token",
      scopes: ["identify", "email"],
      supportsPkce: true,
    },
    gitlab: {
      id: "gitlab",
      name: "GitLab",
      clientId: process.env.GITLAB_CLIENT_ID?.trim(),
      clientSecret: process.env.GITLAB_CLIENT_SECRET?.trim(),
      authorizeUrl: "https://gitlab.com/oauth/authorize",
      tokenUrl: "https://gitlab.com/oauth/token",
      scopes: ["read_user", "openid", "email"],
      supportsPkce: true,
    },
  };
}

export function isOAuthProviderId(value: string): value is OAuthProviderId {
  return (
    value === "google" ||
    value === "github" ||
    value === "microsoft" ||
    value === "apple" ||
    value === "discord" ||
    value === "gitlab"
  );
}

export function listOAuthProvidersStatus(): OAuthProviderMeta[] {
  const configs = getProviderConfigs();
  return Object.values(configs).map((c) => ({
    id: c.id,
    name: c.name,
    configured: Boolean(c.clientId && c.clientSecret),
  }));
}

export function buildOAuthAuthorizeRequest(params: {
  provider: OAuthProviderId;
  redirectUri: string;
  state: string;
}): { url: string; codeVerifier: string } | null {
  const cfg = getProviderConfigs()[params.provider];
  if (!cfg.clientId || !cfg.clientSecret) return null;

  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    scope: cfg.scopes.join(" "),
    state: params.state,
  });

  if (cfg.supportsPkce) {
    search.set("code_challenge", codeChallenge);
    search.set("code_challenge_method", "S256");
  }
  if (cfg.id === "apple") {
    search.set("response_mode", "form_post");
  }

  return {
    url: `${cfg.authorizeUrl}?${search.toString()}`,
    codeVerifier,
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    return JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function exchangeOAuthCodeForIdentity(params: {
  provider: OAuthProviderId;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}): Promise<NormalizedOAuthIdentity> {
  const cfg = getProviderConfigs()[params.provider];
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(`OAuth provider ${cfg.name} is not configured.`);
  }

  const form = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code: params.code,
    redirect_uri: params.redirectUri,
    grant_type: "authorization_code",
  });
  if (cfg.supportsPkce && params.codeVerifier) {
    form.set("code_verifier", params.codeVerifier);
  }

  const tokenRes = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
    body: form.toString(),
  });

  if (!tokenRes.ok) {
    throw new Error(`${cfg.name} token exchange failed (${tokenRes.status}).`);
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    id_token?: string;
  };

  if (params.provider === "apple" && tokenData.id_token) {
    const claims = decodeJwtPayload(tokenData.id_token);
    const sub = typeof claims?.sub === "string" ? claims.sub : "";
    if (!sub) throw new Error("Apple ID token missing subject.");
    const email = typeof claims?.email === "string" ? claims.email.toLowerCase() : null;
    const emailVerified =
      claims?.email_verified === true || claims?.email_verified === "true";
    return {
      provider: "apple",
      providerAccountId: sub,
      email,
      emailVerified,
      displayName: null,
      avatarUrl: null,
    };
  }

  const accessToken = tokenData.access_token;
  if (!accessToken) {
    throw new Error(`${cfg.name} response missing access token.`);
  }

  if (params.provider === "google") {
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error("Failed to fetch Google userinfo.");
    const u = (await res.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!u.sub) throw new Error("Google profile missing subject.");
    return {
      provider: "google",
      providerAccountId: u.sub,
      email: u.email?.toLowerCase() ?? null,
      emailVerified: Boolean(u.email_verified),
      displayName: u.name ?? null,
      avatarUrl: u.picture ?? null,
    };
  }

  if (params.provider === "github") {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "AetherCode-IDE",
    };
    const [userRes, emailsRes] = await Promise.all([
      fetch("https://api.github.com/user", {
        headers,
        signal: AbortSignal.timeout(8000),
      }),
      fetch("https://api.github.com/user/emails", {
        headers,
        signal: AbortSignal.timeout(8000),
      }),
    ]);
    if (!userRes.ok) throw new Error("Failed to fetch GitHub profile.");
    const u = (await userRes.json()) as {
      id?: number;
      name?: string;
      login?: string;
      avatar_url?: string;
    };
    if (!u.id) throw new Error("GitHub profile missing id.");
    let email: string | null = null;
    let emailVerified = false;
    if (emailsRes.ok) {
      const list = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const best =
        list.find((e) => e.primary && e.verified) ??
        list.find((e) => e.verified) ??
        list[0];
      if (best) {
        email = best.email.toLowerCase();
        emailVerified = Boolean(best.verified);
      }
    }
    return {
      provider: "github",
      providerAccountId: String(u.id),
      email,
      emailVerified,
      displayName: u.name ?? u.login ?? null,
      avatarUrl: u.avatar_url ?? null,
    };
  }

  if (params.provider === "microsoft") {
    const res = await fetch("https://graph.microsoft.com/oidc/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error("Failed to fetch Microsoft userinfo.");
    const u = (await res.json()) as {
      sub?: string;
      email?: string;
      name?: string;
    };
    if (!u.sub) throw new Error("Microsoft profile missing subject.");
    return {
      provider: "microsoft",
      providerAccountId: u.sub,
      email: u.email?.toLowerCase() ?? null,
      emailVerified: Boolean(u.email),
      displayName: u.name ?? null,
      avatarUrl: null,
    };
  }

  if (params.provider === "discord") {
    const res = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error("Failed to fetch Discord user.");
    const u = (await res.json()) as {
      id?: string;
      email?: string;
      verified?: boolean;
      global_name?: string;
      username?: string;
      avatar?: string;
    };
    if (!u.id) throw new Error("Discord profile missing id.");
    return {
      provider: "discord",
      providerAccountId: u.id,
      email: u.email?.toLowerCase() ?? null,
      emailVerified: Boolean(u.verified),
      displayName: u.global_name ?? u.username ?? null,
      avatarUrl: u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
        : null,
    };
  }

  // GitLab
  const glRes = await fetch("https://gitlab.com/api/v4/user", {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!glRes.ok) throw new Error("Failed to fetch GitLab user.");
  const gl = (await glRes.json()) as {
    id?: number;
    email?: string;
    name?: string;
    username?: string;
    avatar_url?: string;
    confirmed_at?: string | null;
  };
  if (!gl.id) throw new Error("GitLab profile missing id.");
  return {
    provider: "gitlab",
    providerAccountId: String(gl.id),
    email: gl.email?.toLowerCase() ?? null,
    emailVerified: Boolean(gl.confirmed_at && gl.email),
    displayName: gl.name ?? gl.username ?? null,
    avatarUrl: gl.avatar_url ?? null,
  };
}
