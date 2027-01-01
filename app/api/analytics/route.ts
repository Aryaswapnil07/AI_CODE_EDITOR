import {
  analyticsEventSchema,
  recordAnalyticsEvent,
} from "@/lib/analytics";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

/**
 * GET /api/analytics
 * Returns the signed-in user's own activation/retention summary counts.
 */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(
    req,
    {
      bucket: "analytics-read",
      limit: 60,
      windowMs: 60_000,
    },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const rows = await db.analyticsEvent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 250,
      select: {
        event: true,
        createdAt: true,
      },
    });

    const counts: Record<string, number> = {};
    for (const row of rows) {
      counts[row.event] = (counts[row.event] ?? 0) + 1;
    }

    return Response.json(
      { counts, recentCount: rows.length },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to read analytics.", 500);
  }
}

/**
 * POST /api/analytics
 * Records a validated activation or retention event (never logs PII or code).
 */
export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const rl = checkRateLimit(req, {
    bucket: "analytics-write",
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 4 * 1024);
    if (!body.ok) return body.response;

    const parsed = analyticsEventSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid analytics event payload." },
        { status: 400 }
      );
    }

    const user = await getSessionUser();
    const recorded = await recordAnalyticsEvent({
      userId: user?.id ?? null,
      event: parsed.data.event,
      meta: parsed.data.meta,
    });

    return Response.json(
      { ok: true, recorded },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Failed to record analytics event.", 500);
  }
}
