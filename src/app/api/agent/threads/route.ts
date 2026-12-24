import { NextResponse } from "next/server";
import type { Thread } from "@/types/message";
import prisma from "@/lib/database/prisma";
import { deleteHistory } from "@/lib/agent/memory";
import { readJson } from "@/lib/api/read-json";
import { UpdateThreadBody, DeleteThreadBody } from "./schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ThreadEntity = {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
};
export async function GET() {
  const dbThreads = await prisma.thread.findMany({ orderBy: { updatedAt: "desc" }, take: 50 });
  const threads: Thread[] = dbThreads.map((t: ThreadEntity) => ({
    id: t.id,
    title: t.title,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));
  return NextResponse.json(threads, { status: 200 });
}

export async function POST() {
  const created = await prisma.thread.create({ data: { title: "New thread" } });
  const thread: Thread = {
    id: created.id,
    title: created.title,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
  return NextResponse.json(thread, { status: 201 });
}

const isMissing = (error: unknown) => (error as { code?: string })?.code === "P2025";

export async function PATCH(req: Request) {
  const { data, error } = await readJson(req, UpdateThreadBody);
  if (error) return error;
  try {
    const updated = await prisma.thread.update({
      where: { id: data.id },
      data: { title: data.title },
    });
    return NextResponse.json({
      id: updated.id,
      title: updated.title,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (e) {
    if (isMissing(e)) return NextResponse.json({ error: "Thread not found" }, { status: 404 });
    console.error("Error renaming thread:", e);
    return NextResponse.json({ error: "Failed to rename thread" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const { data, error } = await readJson(req, DeleteThreadBody);
  if (error) return error;
  try {
    const thread = await prisma.thread.findUnique({ where: { id: data.id } });
    if (!thread) return NextResponse.json({ error: "Thread not found" }, { status: 404 });

    // The messages first: if this fails the thread is still listed and can be deleted again.
    await deleteHistory(data.id);
    await prisma.thread.delete({ where: { id: data.id } });
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("Error deleting thread:", e);
    return NextResponse.json({ error: "Failed to delete thread" }, { status: 500 });
  }
}
