import { describe, expect, it } from "vitest";
import { readNdjsonStream } from "@/lib/ndjson";

function makeChunkedResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson" },
  });
}

describe("readNdjsonStream", () => {
  it("buffers partial JSON lines split across chunks", async () => {
    const res = makeChunkedResponse([
      '{"message":{"content":"Hel',
      'lo "},"done":false}\n{"message":{"content":"Wor',
      'ld!"},"done":true}\n',
    ]);

    const tokens: string[] = [];
    let doneCount = 0;

    const full = await readNdjsonStream(res, {
      onToken: (t) => tokens.push(t),
      onDone: () => {
        doneCount++;
      },
    });

    expect(tokens).toEqual(["Hello ", "World!"]);
    expect(full).toBe("Hello World!");
    expect(doneCount).toBeGreaterThanOrEqual(1);
  });

  it("throws when stream emits an explicit error line", async () => {
    const res = makeChunkedResponse(['{"error":"Model not found"}\n']);
    await expect(
      readNdjsonStream(res, { onToken: () => {} })
    ).rejects.toThrow("Model not found");
  });
});
