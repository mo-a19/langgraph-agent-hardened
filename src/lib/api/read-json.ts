import { NextResponse } from "next/server";
import type { z } from "zod";

/** Reads and checks a JSON body. Broken or wrong input is the caller's mistake: 400, never 500. */
export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<{ data: z.infer<T>; error?: never } | { data?: never; error: NextResponse }> {
  const body = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (parsed.success) return { data: parsed.data };
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".");
  return {
    error: NextResponse.json(
      { error: `Invalid request${field ? ` (${field})` : ""}: ${issue?.message ?? "bad JSON"}` },
      { status: 400 },
    ),
  };
}
