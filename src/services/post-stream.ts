/**
 * Reads Server-Sent Events from a POST request. The browser's EventSource can only send GET, which
 * puts the whole message in the address (length limits, server logs) and sends it again by itself
 * after a lost connection, so one message could run twice.
 */
export interface StreamEvent {
  event: string;
  data: string;
}

export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        let event = "message";
        const data: string[] = [];
        for (const line of frame.split("\n")) {
          if (line.startsWith("event: ")) event = line.slice(7);
          else if (line.startsWith("data: ")) data.push(line.slice(6));
        }
        if (data.length > 0) yield { event, data: data.join("\n") };
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** The part of EventSource the chat uses. */
export class PostStream extends EventTarget {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  private readonly abort = new AbortController();

  constructor(url: string, body: unknown) {
    super();
    void this.run(url, body);
  }

  close() {
    this.abort.abort();
  }

  private fail(message: string) {
    if (this.abort.signal.aborted) return;
    this.dispatchEvent(new MessageEvent("error", { data: JSON.stringify({ message }) }));
  }

  private async run(url: string, body: unknown) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: this.abort.signal,
      });
      if (response.status === 401) return this.fail("Please sign in again.");
      if (!response.ok || !response.body) {
        const answer = await response.json().catch(() => null);
        return this.fail(answer?.error ?? `The server answered ${response.status}.`);
      }
      for await (const { event, data } of readEvents(response.body)) {
        if (this.abort.signal.aborted) return;
        const message = new MessageEvent(event, { data });
        if (event === "message") this.onmessage?.(message);
        else this.dispatchEvent(message);
        if (event === "done" || event === "error") return;
      }
      this.fail("The connection was lost before the answer was complete.");
    } catch {
      this.fail("The server could not be reached.");
    }
  }
}
