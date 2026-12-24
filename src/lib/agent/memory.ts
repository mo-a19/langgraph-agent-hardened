import { BaseMessage } from "@langchain/core/messages";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import * as dotenv from "dotenv";

if (process.env.NODE_ENV !== "test") {
  dotenv.config();
}

/** DATABASE_URL, plus sslmode when DB_SSLMODE is set, also when the address has other options. */
export function checkpointerUrl(env: Record<string, string | undefined> = process.env): string {
  const address = env.DATABASE_URL ?? "";
  if (!env.DB_SSLMODE) return address;
  const url = new URL(address);
  url.searchParams.set("sslmode", env.DB_SSLMODE);
  return url.toString();
}

/**
 * Creates a PostgresSaver instance using environment variables
 * @returns PostgresSaver instance
 */
export function createPostgresMemory(): PostgresSaver {
  return PostgresSaver.fromConnString(checkpointerUrl());
}

/**
 * Retrieves the message history for a specific thread.
 * @param threadId - The ID of the thread to retrieve history for.
 * @returns An array of messages associated with the thread.
 */
export const getHistory = async (threadId: string): Promise<BaseMessage[]> => {
  await setupCheckpointer();
  const history = await postgresCheckpointer.get({
    configurable: { thread_id: threadId },
  });
  return Array.isArray(history?.channel_values?.messages) ? history.channel_values.messages : [];
};

export const postgresCheckpointer = createPostgresMemory();

let setupPromise: Promise<void> | null = null;

/** Creates the checkpointer's tables once. A failed try is not remembered, so the next can work. */
export function setupCheckpointer(): Promise<void> {
  setupPromise ??= postgresCheckpointer.setup().catch((error) => {
    setupPromise = null;
    throw error;
  });
  return setupPromise;
}

/** Deletes everything that was said in a thread, not only its title. */
export async function deleteHistory(threadId: string): Promise<void> {
  await setupCheckpointer();
  await postgresCheckpointer.deleteThread(threadId);
}
