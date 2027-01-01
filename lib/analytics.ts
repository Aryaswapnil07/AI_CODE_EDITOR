import { z } from "zod";
import { db } from "@/lib/db";
import { logWarn } from "@/lib/logger";

export const ALLOWED_ANALYTICS_EVENTS = [
  "signup_completed",
  "workspace_created",
  "ide_run",
  "ai_chat",
  "onboarding_completed",
] as const;

export type AnalyticsEventName = (typeof ALLOWED_ANALYTICS_EVENTS)[number];

const ALLOWED_META_KEYS = new Set([
  "template",
  "language",
  "provider",
  "mode",
  "method",
  "guest",
  "step",
]);

export const analyticsEventSchema = z.object({
  event: z.enum(ALLOWED_ANALYTICS_EVENTS),
  meta: z
    .record(
      z.string().max(32),
      z.union([z.string().max(64), z.number().finite(), z.boolean()])
    )
    .optional(),
});

/**
 * Keeps only non-PII whitelisted event attributes and truncates safely.
 */
export function sanitizeAnalyticsMeta(
  meta?: Record<string, string | number | boolean>
): string {
  if (!meta) return "{}";
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!ALLOWED_META_KEYS.has(key)) continue;
    if (typeof value === "string") {
      if (value.includes("@") || value.length > 64) continue;
      clean[key] = value.slice(0, 64);
    } else {
      clean[key] = value;
    }
  }
  const encoded = JSON.stringify(clean);
  return encoded.length <= 512 ? encoded : "{}";
}

/**
 * Records an activation or retention event without ever blocking core user flows.
 */
export async function recordAnalyticsEvent(params: {
  userId?: string | null;
  event: AnalyticsEventName;
  meta?: Record<string, string | number | boolean>;
}): Promise<boolean> {
  try {
    await db.analyticsEvent.create({
      data: {
        userId: params.userId ?? null,
        event: params.event,
        meta: sanitizeAnalyticsMeta(params.meta),
      },
    });
    return true;
  } catch (err) {
    logWarn("Analytics event write skipped", {
      event: params.event,
      reason: err instanceof Error ? err.message : "unknown",
    });
    return false;
  }
}
