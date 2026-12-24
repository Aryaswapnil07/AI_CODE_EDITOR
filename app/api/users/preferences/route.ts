import { connection } from "next/server";
import { z } from "zod";
import { readBoundedJson, safeApiError } from "@/lib/apiErrors";
import { getSessionUser } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/cryptoSecrets";
import { db } from "@/lib/db";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";
import { ensureUserBootstrapRecords } from "@/lib/sessionManager";

const prefsSchema = z.object({
  theme: z.enum(["light", "dark", "system", "high-contrast"]).optional(),
  fontFamily: z.string().trim().min(1).max(64).optional(),
  fontSize: z.number().int().min(11).max(24).optional(),
  fontWeight: z.enum(["400", "500", "600"]).optional(),
  lineHeight: z.number().int().min(16).max(32).optional(),
  tabSize: z.number().int().min(2).max(8).optional(),
  wordWrap: z.boolean().optional(),
  minimap: z.boolean().optional(),
  lineNumbers: z.boolean().optional(),
  bracketPairColorization: z.boolean().optional(),
  autoSave: z.boolean().optional(),
  formatOnSave: z.boolean().optional(),
  autoClosingBrackets: z.boolean().optional(),
  autoClosingQuotes: z.boolean().optional(),
  intellisense: z.boolean().optional(),
  defaultWorkspace: z.string().trim().max(64).optional(),
  defaultLanguage: z.string().trim().max(32).optional(),
  defaultTemplate: z.string().trim().max(32).optional(),
  defaultShell: z.enum(["jsh", "local"]).optional(),
  editorLayout: z.enum(["standard", "zen", "compact"]).optional(),
  sidebarPosition: z.enum(["left", "right"]).optional(),
  panelPosition: z.enum(["bottom", "right"]).optional(),
  terminalVisible: z.boolean().optional(),
  previewVisible: z.boolean().optional(),
  defaultAiProvider: z.enum(["ollama", "webllm", "gemini", "demo"]).optional(),
  defaultAiModel: z.string().trim().min(1).max(128).optional(),
  aiEnabled: z.boolean().optional(),
  aiResponseStyle: z.enum(["concise", "detailed", "pedagogical"]).optional(),
  codeExplanation: z.boolean().optional(),
  autoDebugging: z.boolean().optional(),
  codeCompletion: z.boolean().optional(),
  saveChatHistory: z.boolean().optional(),
  contextAware: z.boolean().optional(),
  notifySecurityAlerts: z.boolean().optional(),
  notifyLoginAlerts: z.boolean().optional(),
  notifyProductUpdates: z.boolean().optional(),
});

export async function GET() {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  await ensureUserBootstrapRecords(user.id, { displayName: user.name });
  const preferences = await db.userPreferences.findUnique({
    where: { userId: user.id },
  });
  return Response.json(
    { preferences },
    { headers: { "Cache-Control": "no-store" } }
  );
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
    { bucket: "users-prefs", limit: 30, windowMs: 60_000 },
    user.id
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await readBoundedJson(req, 16 * 1024);
    if (!body.ok) return body.response;
    const parsed = prefsSchema.safeParse(body.data);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid preferences." },
        { status: 400 }
      );
    }

    await ensureUserBootstrapRecords(user.id, { displayName: user.name });
    const preferences = await db.userPreferences.update({
      where: { userId: user.id },
      data: parsed.data,
    });

    return Response.json({ preferences });
  } catch (err) {
    return safeApiError(err, "Failed to update preferences.", 500);
  }
}
