import { NextResponse } from "next/server";
import { fetchThreadHistory } from "@/services/agentService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ threadId: string }> }) {
  // In Next.js 15 dynamic route handlers, params is now async.
  const { threadId } = await params;

  try {
    return NextResponse.json(await fetchThreadHistory(threadId));
  } catch (error) {
    // Not an empty list: that would look as if the conversation was gone.
    console.error("Could not read history:", error);
    return NextResponse.json({ error: "Could not read the conversation" }, { status: 500 });
  }
}
