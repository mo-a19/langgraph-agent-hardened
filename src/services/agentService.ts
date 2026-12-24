import { ensureAgent } from "@/lib/agent";
import { ensureThread } from "@/lib/thread";
import type { MessageOptions, MessageResponse, ToolCall } from "@/types/message";
import prisma from "@/lib/database/prisma";
import { getHistory } from "@/lib/agent/memory";
import { randomUUID } from "crypto";
import { BaseMessage, HumanMessage, type AIMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { processAttachmentsForAI } from "@/lib/storage/content";
import { CallbackHandler } from "@langfuse/langchain";

// Only instantiate when tracing is explicitly enabled to avoid silent errors
// when Langfuse credentials are absent.
const langfuseHandler = process.env.LANGFUSE_ENABLED === "true" ? new CallbackHandler() : null;

/**
 * Returns an async iterable producing incremental AI text chunks for a user text input.
 * Thread is ensured before streaming. The consumer (route) can package into SSE or any protocol.
 */
export async function streamResponse(params: {
  threadId: string;
  userText: string;
  opts?: MessageOptions;
}) {
  const { threadId, userText, opts } = params;
  await ensureThread(threadId, userText);

  // If allowTool is present, use Command with resume action instead of regular inputs
  if (opts?.allowTool) {
    // One decision covers every call in the paused step (see approveToolCall in builder.ts).
    const inputs = new Command({
      resume: { action: opts.allowTool === "allow" ? "continue" : "deny" },
    });

    const { agent, close } = await ensureAgent({
      model: opts?.model,
      provider: opts?.provider,
      approveAllTools: opts?.approveAllTools,
    });
    return streamAgent(agent, inputs, threadId, close);
  }

  // Build multimodal message with attachments
  let messageContent: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;

  if (opts?.attachments && opts.attachments.length > 0) {
    // Process attachments and build content array
    const attachmentContents = await processAttachmentsForAI(opts.attachments);

    // Combine user text with attachment contents
    messageContent = [{ type: "text", text: userText }, ...attachmentContents];
  } else {
    // Simple text message
    messageContent = userText;
  }

  const inputs = {
    messages: [new HumanMessage({ content: messageContent })],
  };

  const { agent, close } = await ensureAgent({
    model: opts?.model,
    provider: opts?.provider,
    approveAllTools: opts?.approveAllTools,
  });
  return streamAgent(agent, inputs, threadId, close);
}

/** Starts the run; closes the MCP connections if it fails to start. */
async function streamAgent(
  agent: Awaited<ReturnType<typeof ensureAgent>>["agent"],
  inputs: unknown,
  threadId: string,
  close: () => Promise<void>,
) {
  try {
    // Type assertion needed for Command union with state update in v1
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const iterable = await agent.stream(inputs as any, {
      streamMode: ["updates"],
      configurable: { thread_id: threadId },
      ...(langfuseHandler ? { callbacks: [langfuseHandler] } : {}),
    });
    return generator(iterable, close);
  } catch (error) {
    await close();
    throw error;
  }
}

// Helper generator function to process stream chunks. `close` releases the run's MCP
// connections once the stream ends, however it ends.
async function* generator(
  iterable: AsyncIterable<unknown>,
  close: () => Promise<void>,
): AsyncGenerator<MessageResponse, void, unknown> {
  try {
    yield* processChunks(iterable);
  } finally {
    await close();
  }
}

async function* processChunks(
  iterable: AsyncIterable<unknown>,
): AsyncGenerator<MessageResponse, void, unknown> {
  for await (const chunk of iterable) {
    if (!chunk) continue;

    // Handle tuple format: [type, data]
    if (Array.isArray(chunk) && chunk.length === 2) {
      const [chunkType, chunkData] = chunk;

      if (chunkType !== "updates" || !chunkData || typeof chunkData !== "object") continue;

      // ['updates', { agent: { messages } }]: the model's answers and tool requests.
      // ['updates', { tools: { messages } }]: what the tools returned.
      const { agent, tools } = chunkData as Record<string, { messages?: unknown } | undefined>;
      for (const message of [agent?.messages ?? []].flat()) {
        if (!(message instanceof BaseMessage) || message.getType() !== "ai") continue;
        const processed = processAIMessage(message as AIMessage);
        if (processed) yield processed;
      }
      for (const message of [tools?.messages ?? []].flat()) {
        if (message instanceof BaseMessage && message.getType() === "tool") {
          yield message.toDict() as MessageResponse;
        }
      }
    }
  }
}

/**
 * The text and tool calls of one model answer. The calls are read from `tool_calls`, which every
 * provider fills in, not from the shape of `content`, which is different for each of them.
 */
function processAIMessage(message: AIMessage): MessageResponse | null {
  const text =
    typeof message.content === "string"
      ? message.content
      : message.content
          .map((part) => ("text" in part && typeof part.text === "string" ? part.text : ""))
          .join("");
  const toolCalls = (message.tool_calls ?? []) as ToolCall[];
  if (!text.trim() && toolCalls.length === 0) return null;
  return {
    type: "ai",
    data: {
      id: message.id || randomUUID(),
      content: text,
      ...(toolCalls.length > 0 && { tool_calls: toolCalls }),
    },
  };
}

/** Fetch prior messages for a thread from the LangGraph checkpoint/memory system. */
export async function fetchThreadHistory(threadId: string): Promise<MessageResponse[]> {
  const thread = await prisma.thread.findUnique({ where: { id: threadId } });
  if (!thread) return [];
  const history = await getHistory(threadId);
  return history.map((msg: BaseMessage) => msg.toDict() as MessageResponse);
}
