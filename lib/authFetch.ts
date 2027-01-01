"use client";

let refreshInFlight: Promise<boolean> | null = null;

async function attemptSessionRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch("/api/auth/refresh", { method: "POST" })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return await refreshInFlight;
}

/**
 * Authenticated fetch wrapper that automatically attempts a single
 * refresh-token rotation when receiving HTTP 401 and retries the request once.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const first = await fetch(input, init);
  if (first.status !== 401) {
    return first;
  }

  const refreshed = await attemptSessionRefresh();
  if (!refreshed) {
    return first;
  }

  return await fetch(input, init);
}
