import { connection } from "next/server";
import { isEmailDeliveryConfigured } from "@/lib/mailer";
import { listOAuthProvidersStatus } from "@/lib/oauth";

export async function GET() {
  await connection();
  return Response.json(
    {
      oauthProviders: listOAuthProvidersStatus(),
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
      passkeysSupported: true,
      totpSupported: true,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
