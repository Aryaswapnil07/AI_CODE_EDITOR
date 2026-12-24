import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/sessionManager";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id } = await params;
  const deleted = await db.passkey.deleteMany({
    where: { id, userId: user.id },
  });
  if (deleted.count === 0) {
    return Response.json({ error: "Passkey not found." }, { status: 404 });
  }

  await writeAuditLog({
    userId: user.id,
    event: "passkey_removed",
    detail: `Removed passkey ${id}`,
    req,
  });

  return Response.json({ deleted: true });
}
