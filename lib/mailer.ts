export interface MailDeliveryResult {
  delivered: boolean;
  provider: "resend" | "unconfigured";
  reason?: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<MailDeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      delivered: false,
      provider: "unconfigured",
      reason:
        "Transactional email delivery is not configured (set RESEND_API_KEY and EMAIL_FROM).",
    };
  }

  const from =
    process.env.EMAIL_FROM?.trim() || "AetherCode Security <onboarding@resend.dev>";

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      return {
        delivered: false,
        provider: "resend",
        reason: `Email delivery failed (${res.status}): ${msg.slice(0, 120)}`,
      };
    }

    return { delivered: true, provider: "resend" };
  } catch (err) {
    return {
      delivered: false,
      provider: "resend",
      reason: err instanceof Error ? err.message : "Email request failed",
    };
  }
}
