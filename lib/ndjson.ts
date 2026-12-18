/**
 * Reads an NDJSON response stream line by line, buffering incomplete trailing
 * chunks across reads and invoking onToken for each content delta.
 */
export async function readNdjsonStream(
  response: Response,
  callbacks: {
    onToken: (token: string) => void;
    onDone?: () => void;
  }
): Promise<string> {
  if (!response.body) {
    throw new Error("Response body is empty");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed = JSON.parse(line) as {
            message?: { content?: string };
            response?: string;
            error?: string;
            done?: boolean;
          };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          const delta = parsed.message?.content ?? parsed.response ?? "";
          if (delta) {
            accumulated += delta;
            callbacks.onToken(delta);
          }
          if (parsed.done) {
            callbacks.onDone?.();
          }
        } catch (err) {
          if (err instanceof SyntaxError) {
            // Skip malformed partial JSON line gracefully
            continue;
          }
          throw err;
        }
      }
    }

    const trailing = buffer.trim();
    if (trailing) {
      try {
        const parsed = JSON.parse(trailing) as {
          message?: { content?: string };
          response?: string;
        };
        const delta = parsed.message?.content ?? parsed.response ?? "";
        if (delta) {
          accumulated += delta;
          callbacks.onToken(delta);
        }
      } catch {
        // Ignore incomplete trailing fragment
      }
    }

    callbacks.onDone?.();
    return accumulated;
  } finally {
    reader.releaseLock();
  }
}
