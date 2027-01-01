import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import {
  getSessionUser,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
  buildSessionCookieOptions,
} from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { validateUsername } from "@/lib/passwordStrength";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import {
  ensureUserBootstrapRecords,
  revokeCurrentSession,
  revokeOtherUserSessions,
  writeAuditLog,
} from "@/lib/sessionManager";
import { loadFullAccountData } from "@/lib/userService";
import { cookies } from "next/headers";

const SAFE_RASTER_DATA_IMAGE =
  /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

const optionalUrl = z
  .string()
  .trim()
  .max(240)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("https://") ||
      v.startsWith("http://") ||
      SAFE_RASTER_DATA_IMAGE.test(v),
    "Must be a valid http(s) URL or raster PNG/JPEG/WebP data image"
  );

const patchUserSchema = z.object({
  fullName: z.string().trim().min(1).max(80).optional(),
  username: z.string().trim().min(3).max(30).optional(),
  email: z.string().trim().email().max(160).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  displayName: z.string().trim().max(80).optional(),
  avatarUrl: optionalUrl.optional(),
  bio: z.string().trim().max(500).optional(),
  location: z.string().trim().max(80).optional(),
  websiteUrl: optionalUrl.optional(),
  portfolioUrl: optionalUrl.optional(),
  githubUrl: optionalUrl.optional(),
  linkedinUrl: optionalUrl.optional(),
  otherSocialUrl: optionalUrl.optional(),
  developerRole: z.string().trim().max(64).optional(),
  experienceLevel: z.string().trim().max(40).optional(),
  languages: z.array(z.string().trim().max(32)).max(20).optional(),
  frameworks: z.array(z.string().trim().max(32)).max(20).optional(),
  technologies: z.array(z.string().trim().max(32)).max(20).optional(),
  skills: z.array(z.string().trim().max(32)).max(30).optional(),
  favouriteLanguage: z.string().trim().max(32).optional(),
  preferredEnv: z.string().trim().max(64).optional(),
  intro: z.string().trim().max(1200).optional(),
  visibility: z.enum(["public", "private", "unlisted"]).optional(),
  showEmail: z.boolean().optional(),
  showActivity: z.boolean().optional(),
  showProjects: z.boolean().optional(),
  onboardingCompleted: z.boolean().optional(),
});

const deleteAccountSchema = z.object({
  confirmation: z.literal("DELETE"),
  password: z.string().min(1).max(128).optional(),
});

export async function GET() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  await ensureUserBootstrapRecords(user.id, { displayName: user.name });
  const data = await loadFullAccountData(user.id);
  if (!data) {
    return Response.json({ error: "Account not found." }, { status: 404 });
  }

  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  const rl = checkRateLimit(
    req,
    { bucket: "users-me-write", limit: 25, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 64 * 1024);
    if (!body.ok) return body.response;

    const parsed = patchUserSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile update." },
        { status: 400 }
      );
    }

    const dbUser = await db.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        passwordHash: true,
        role: true,
      },
    });
    if (!dbUser) {
      return Response.json({ error: "Account not found." }, { status: 404 });
    }

    const d = parsed.data;
    const userUpdates: Record<string, unknown> = {};

    if (d.fullName !== undefined) userUpdates.name = d.fullName;

    if (d.username !== undefined) {
      const check = validateUsername(d.username);
      if (!check.valid) {
        return Response.json(
          { error: check.error ?? "Invalid username." },
          { status: 400 }
        );
      }
      if (check.normalized !== dbUser.username) {
        const taken = await db.user.findFirst({
          where: {
            OR: [
              { username: check.normalized },
              { previousUsername: check.normalized },
            ],
            id: { not: dbUser.id },
          },
          select: { id: true },
        });
        if (taken) {
          return Response.json(
            { error: "That username is already taken." },
            { status: 409 }
          );
        }
        if (dbUser.username) {
          userUpdates.previousUsername = dbUser.username;
        }
        userUpdates.username = check.normalized;
      }
    }

    if (d.email !== undefined) {
      const nextEmail = d.email.toLowerCase().trim();
      if (nextEmail !== dbUser.email) {
        if (dbUser.passwordHash) {
          if (
            !d.currentPassword ||
            !verifyPassword(d.currentPassword, dbUser.passwordHash)
          ) {
            return Response.json(
              { error: "Confirm your current password to change your email address." },
              { status: 403 }
            );
          }
        }
        const conflict = await db.user.findUnique({
          where: { email: nextEmail },
          select: { id: true },
        });
        if (conflict) {
          return Response.json(
            { error: "Email address is already in use." },
            { status: 409 }
          );
        }
        userUpdates.email = nextEmail;
        userUpdates.emailVerifiedAt = null;
      }
    }

    await ensureUserBootstrapRecords(dbUser.id, { displayName: dbUser.name });

    const profileUpdates: Record<string, unknown> = {};
    if (d.displayName !== undefined) profileUpdates.displayName = d.displayName;
    if (d.avatarUrl !== undefined) profileUpdates.avatarUrl = d.avatarUrl || null;
    if (d.bio !== undefined) profileUpdates.bio = d.bio;
    if (d.location !== undefined) profileUpdates.location = d.location;
    if (d.websiteUrl !== undefined) profileUpdates.websiteUrl = d.websiteUrl;
    if (d.portfolioUrl !== undefined) profileUpdates.portfolioUrl = d.portfolioUrl;
    if (d.githubUrl !== undefined) profileUpdates.githubUrl = d.githubUrl;
    if (d.linkedinUrl !== undefined) profileUpdates.linkedinUrl = d.linkedinUrl;
    if (d.otherSocialUrl !== undefined) profileUpdates.otherSocialUrl = d.otherSocialUrl;
    if (d.developerRole !== undefined) profileUpdates.developerRole = d.developerRole;
    if (d.experienceLevel !== undefined) profileUpdates.experienceLevel = d.experienceLevel;
    if (d.languages !== undefined) profileUpdates.languages = JSON.stringify(d.languages);
    if (d.frameworks !== undefined) profileUpdates.frameworks = JSON.stringify(d.frameworks);
    if (d.technologies !== undefined) profileUpdates.technologies = JSON.stringify(d.technologies);
    if (d.skills !== undefined) profileUpdates.skills = JSON.stringify(d.skills);
    if (d.favouriteLanguage !== undefined) profileUpdates.favouriteLanguage = d.favouriteLanguage;
    if (d.preferredEnv !== undefined) profileUpdates.preferredEnv = d.preferredEnv;
    if (d.intro !== undefined) profileUpdates.intro = d.intro;
    if (d.visibility !== undefined) profileUpdates.visibility = d.visibility;
    if (d.showEmail !== undefined) profileUpdates.showEmail = d.showEmail;
    if (d.showActivity !== undefined) profileUpdates.showActivity = d.showActivity;
    if (d.showProjects !== undefined) profileUpdates.showProjects = d.showProjects;
    if (d.onboardingCompleted !== undefined) {
      profileUpdates.onboardingCompleted = d.onboardingCompleted;
    }

    const updatedSessionUser = await db.$transaction(async (tx) => {
      let nextUser: {
        id: string;
        email: string;
        name: string | null;
        username: string | null;
        role: string;
      } | null = null;

      if (Object.keys(userUpdates).length > 0) {
        nextUser = await tx.user.update({
          where: { id: dbUser.id },
          data: userUpdates,
          select: { id: true, email: true, name: true, username: true, role: true },
        });
      }

      if (Object.keys(profileUpdates).length > 0) {
        await tx.userProfile.update({
          where: { userId: dbUser.id },
          data: profileUpdates,
        });
      }

      await tx.auditLog.create({
        data: {
          userId: dbUser.id,
          event: "profile_updated",
          detail: "Updated developer profile settings",
        },
      });

      return nextUser;
    });

    if (updatedSessionUser) {
      const token = await signSessionToken(
        {
          ...updatedSessionUser,
          sid: user.sid,
        },
        1000 * 60 * 60 * 24
      );
      const cookieStore = await cookies();
      cookieStore.set(
        SESSION_COOKIE_NAME,
        token,
        await buildSessionCookieOptions(req, 60 * 60 * 24)
      );
    }

    const refreshed = await loadFullAccountData(dbUser.id);
    return Response.json(refreshed, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return safeApiError(err, "Failed to update account profile.", 500);
  }
}

export async function DELETE(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const body = await readBoundedJson(req, 8 * 1024);
    if (!body.ok) return body.response;
    const parsed = deleteAccountSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: 'Type "DELETE" to confirm account deletion.' },
        { status: 400 }
      );
    }

    const dbUser = await db.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true },
    });
    if (!dbUser) {
      return Response.json({ error: "Account not found." }, { status: 404 });
    }

    if (dbUser.passwordHash) {
      if (
        !parsed.data.password ||
        !verifyPassword(parsed.data.password, dbUser.passwordHash)
      ) {
        return Response.json(
          { error: "Current password is required to delete your account." },
          { status: 403 }
        );
      }
    }

    // Revoke sessions, scrub credentials, soft-delete user with anonymized identifiers
    await revokeOtherUserSessions(dbUser.id);
    await revokeCurrentSession();
    await db.user.update({
      where: { id: dbUser.id },
      data: {
        deletedAt: new Date(),
        email: `deleted_${dbUser.id}@deleted.invalid`,
        username: null,
        previousUsername: null,
        name: "Deleted User",
        passwordHash: null,
      },
    });
    await db.oAuthAccount.deleteMany({ where: { userId: dbUser.id } });
    await db.passkey.deleteMany({ where: { userId: dbUser.id } });

    return Response.json({ deleted: true });
  } catch (err) {
    return safeApiError(err, "Failed to delete account.", 500);
  }
}
