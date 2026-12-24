import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { revokeCurrentSession, writeAuditLog } from "@/lib/sessionManager";

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  await revokeCurrentSession();
  if (user) {
    await writeAuditLog({
      userId: user.id,
      event: "logout",
      detail: "Signed out current session",
      req,
    });
  }
  return Response.json(
    { user: null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
