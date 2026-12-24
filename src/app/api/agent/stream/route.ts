import { streamResponse } from "@/services/agentService";
import { readJson } from "@/lib/api/read-json";
import { StreamBody } from "./schema";
import { createSseSink, type SseSink } from "./sse-sink";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Runs the agent for one message (or one tool decision) and streams the answer as SSE. */
export async function POST(req: Request) {
  const { data, error } = await readJson(req, StreamBody);
  if (error) return error;
  const { content, threadId, ...opts } = data;

  // Thread existence handled in service.

  let sink: SseSink | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Writes after the client disconnects are dropped instead of throwing, so the run keeps
      // going to the end (and is saved) even when the tab is closed.
      const out = createSseSink(controller);
      sink = out;

      // Initial comment to establish stream
      out.comment("connected");

      // Run the agent streaming in the background
      (async () => {
        try {
          const iterable = await streamResponse({
            threadId,
            userText: content,
            opts,
          });
          for await (const chunk of iterable) {
            // Only forward AI/tool chunks; ignore human/system
            if (chunk.type === "ai" || chunk.type === "tool") {
              out.send(chunk);
            }
          }

          // Signal completion
          out.event("done", {});
        } catch (err: unknown) {
          console.error("Agent stream error:", err);
          // The full reason is in the server log; provider errors can contain settings.
          out.event("error", {
            message: "The agent could not finish this answer. The server log has the reason.",
            threadId,
          });
        } finally {
          out.close();
        }
      })();
    },
    cancel() {
      // The client went away. The run keeps draining to the end; its writes are dropped.
      sink?.disconnect();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
