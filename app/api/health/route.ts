import { connection } from "next/server";
import { safeApiError } from "@/lib/apiErrors";
import { db } from "@/lib/db";

export async function GET() {
  await connection();
  const startedAt = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json(
      {
        ok: true,
        database: "sqlite",
        dbLatencyMs: Date.now() - startedAt,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return safeApiError(err, "Database unavailable", 500);
  }
}
