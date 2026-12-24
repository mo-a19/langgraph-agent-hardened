import { z } from "@/lib/api/openapi/zod";
import { registry } from "@/lib/api/openapi/registry";
import { ErrorResponse } from "@/lib/api/openapi/common";
import { isServableFileKey } from "@/lib/storage/file-url";

const Attachment = z.object({
  url: z.string().max(500),
  key: z.string().refine(isServableFileKey, "not an uploaded file"),
  name: z.string().min(1).max(255),
  type: z.string().max(100),
  size: z.number().nonnegative(),
});

export const StreamBody = z
  .object({
    threadId: z.string().min(1).max(100),
    content: z.string().max(100_000).default("").openapi({ example: "Hello" }),
    model: z.string().min(1).max(100).optional(),
    provider: z.enum(["openai", "google", "anthropic"]).optional(),
    allowTool: z
      .enum(["allow", "deny"])
      .optional()
      .openapi({ description: "Decision about the tool calls the agent is waiting for" }),
    approveAllTools: z
      .boolean()
      .optional()
      .openapi({ description: "Skip per-tool approval prompts" }),
    attachments: z.array(Attachment).max(10).optional(),
  })
  .refine((body) => body.allowTool || body.content.trim() || body.attachments?.length, {
    message: "a message is required",
    path: ["content"],
  })
  .openapi("StreamBody");

registry.registerPath({
  method: "post",
  path: "/api/agent/stream",
  operationId: "streamAgentResponse",
  summary: "Stream an agent response (SSE)",
  description:
    "Server-Sent Events stream of incremental AI/tool message chunks from the LangGraph agent.\n\n" +
    "Event format:\n" +
    "- `data: <MessageResponse JSON>` — incremental ai/tool chunks\n" +
    "- `event: done` / `data: {}` — completion\n" +
    "- `event: error` / `data: { message, threadId }` — stream error",
  tags: ["Agent"],
  request: { body: { content: { "application/json": { schema: StreamBody } } } },
  responses: {
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponse } },
    },
    200: {
      description: "SSE stream of message chunks",
      content: {
        "text/event-stream": {
          schema: z.string().openapi({ description: "Server-Sent Events stream" }),
        },
      },
    },
  },
});
