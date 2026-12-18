import { connection } from "next/server";
import { safeApiError } from "@/lib/apiErrors";
import { db } from "@/lib/db";

export async function GET() {
  await connection();
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({
      ok: true,
      database: "sqlite",
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  } catch (err) {
    return safeApiError(err, "Database unavailable", 500);
  }
}
