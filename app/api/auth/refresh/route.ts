import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { rotateRefreshToken } from "@/lib/sessionManager";

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const rl = checkRateLimit(req, {
    bucket: "auth-refresh",
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const rotated = await rotateRefreshToken(req);
  if (!rotated) {
    return Response.json(
      { error: "Session refresh expired or invalid." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  return Response.json(
    { user: rotated.user },
    { headers: { "Cache-Control": "no-store" } }
  );
}
