import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "@/services/post-stream";

const fake = vi.hoisted(() => ({ ran: 0, fail: false }));

/** Asks for the `greet` tool once, the way OpenAI does: no text, only tool calls. */
class FakeModel extends BaseChatModel {
  _llmType() {
    return "fake";
  }
  override bindTools() {
    return this;
  }
  async _generate(messages: BaseMessage[]) {
    if (fake.fail) throw new Error("bad key sk-secret");
    const last = messages.at(-1)!;
    const message =
      last.getType() === "human" && last.text.includes("greet")
        ? new AIMessage({
            content: "",
            tool_calls: [{ id: "call_1", name: "test_greet", args: { name: "Ann" } }],
          })
        : new AIMessage(last.getType() === "tool" ? `Result: ${last.text}` : "Hello!");
    return { generations: [{ text: "", message }] };
  }
}
vi.mock("@/lib/agent/util", async (original) => ({
  ...(await original<object>()),
  createChatModel: () => new FakeModel({}),
}));
vi.mock("@/lib/agent/mcp", () => ({
  openMCPTools: async () => ({
    tools: [
      tool(
        ({ name }) => {
          fake.ran++;
          return `Hi ${name}`;
        },
        { name: "test_greet", description: "", schema: z.object({ name: z.string() }) },
      ),
    ],
    toolsByServer: {},
    close: async () => {},
  }),
}));

const { POST: stream } = await import("@/app/api/agent/stream/route");
const threads = await import("@/app/api/agent/threads/route");
const servers = await import("@/app/api/mcp-servers/route");
const { GET: history } = await import("@/app/api/agent/history/[threadId]/route");
const { checkpointerUrl, postgresCheckpointer } = await import("@/lib/agent/memory");

const request = (method: string, body: unknown) =>
  new Request("http://localhost/x", {
    method,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
async function send(body: Record<string, unknown>) {
  const response = await stream(request("POST", body));
  const events = [];
  for await (const { event, data } of readEvents(response.body!)) {
    events.push({ event, data: JSON.parse(data) });
  }
  return events;
}
const read = async (threadId: string) =>
  (
    await history(new Request("http://localhost/x"), { params: Promise.resolve({ threadId }) })
  ).json();

beforeEach(() => {
  fake.ran = 0;
  fake.fail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("conversation", () => {
  it("answers and remembers", async () => {
    const events = await send({ threadId: "t1", content: "hey" });
    expect(events.map((e) => e.event)).toEqual(["message", "done"]);
    expect(events[0].data).toMatchObject({ type: "ai", data: { content: "Hello!" } });
    expect(await read("t1")).toHaveLength(2);
  });

  it("shows a tool request that comes without text, and runs it only after yes", async () => {
    const asked = await send({ threadId: "t2", content: "greet Ann" });
    expect(asked[0].data.data.tool_calls).toMatchObject([{ name: "test_greet" }]);
    expect(fake.ran).toBe(0);
    const answer = await send({ threadId: "t2", allowTool: "allow" });
    expect(fake.ran).toBe(1);
    expect(answer.map((e) => e.data.type)).toEqual(["tool", "ai", undefined]);
    expect(answer[0].data.data.content).toBe("Hi Ann");
    expect(answer[1].data.data.content).toBe("Result: Hi Ann");
  });

  it("does not run a tool after no", async () => {
    await send({ threadId: "t3", content: "greet Ann" });
    const answer = await send({ threadId: "t3", allowTool: "deny" });
    expect(fake.ran).toBe(0);
    expect(answer.at(-1)!.event).toBe("done");
  });

  it("does not send provider details to the browser", async () => {
    fake.fail = true;
    const events = await send({ threadId: "t4", content: "hey" });
    expect(events.at(-1)!.event).toBe("error");
    expect(JSON.stringify(events)).not.toContain("sk-secret");
  });

  it.each([
    ["not JSON", "{"],
    ["no message", { threadId: "t" }],
    ["no thread", { content: "hey" }],
    ["unknown provider", { threadId: "t", content: "hey", provider: "x" }],
    [
      "a file that was not uploaded",
      {
        threadId: "t",
        content: "hey",
        attachments: [{ url: "", key: "../other/secret", name: "a", type: "text/plain", size: 1 }],
      },
    ],
  ])("refuses %s", async (_name, body) => {
    expect((await stream(request("POST", body))).status).toBe(400);
  });
});

describe("threads", () => {
  it("deletes the messages together with the thread", async () => {
    await send({ threadId: "gone", content: "my secret" });
    const config = { configurable: { thread_id: "gone" } };
    expect(await postgresCheckpointer.get(config)).toBeDefined();
    expect((await threads.DELETE(request("DELETE", { id: "gone" }))).status).toBe(200);
    expect(await postgresCheckpointer.get(config)).toBeUndefined();
    expect((await threads.DELETE(request("DELETE", { id: "gone" }))).status).toBe(404);
  });

  it("answers 404 when a renamed thread does not exist", async () => {
    expect((await threads.PATCH(request("PATCH", { id: "no", title: "x" }))).status).toBe(404);
  });
});

describe("tool servers", () => {
  const create = (body: unknown) => servers.POST(request("POST", body));

  it("saves a correct one, once", async () => {
    const server = { name: "files", type: "http", url: "https://example.com/mcp" };
    expect((await create(server)).status).toBe(201);
    expect((await create(server)).status).toBe(409);
  });

  it.each([
    { name: "a", type: "http" },
    { name: "a", type: "http", url: "file:///etc/passwd" },
    { name: "a", type: "stdio" },
    { name: "a", type: "stdio", command: "x", args: "not a list" },
    { name: "has spaces", type: "stdio", command: "x" },
    { name: "a", type: "other" },
  ])("refuses %j", async (body) => {
    expect((await create(body)).status).toBe(400);
  });
});

it("adds sslmode to an address that already has options", () => {
  const url = checkpointerUrl({
    DATABASE_URL: "postgresql://u:p@host/db?schema=public",
    DB_SSLMODE: "require",
  });
  expect(url).toBe("postgresql://u:p@host/db?schema=public&sslmode=require");
});
