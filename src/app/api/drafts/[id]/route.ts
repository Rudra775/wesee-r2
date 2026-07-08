import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { updateDraftSchema } from "@/lib/validation";
import { withHandler } from "@/lib/withHandler";

export function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withHandler(async () => {
    const { id } = await params;
    const draftId = Number(id);

    if (isNaN(draftId)) {
      return NextResponse.json({ error: "Invalid draft id" }, { status: 400 });
    }

    const draft = await prisma.draft.findUnique({ where: { id: draftId } });

    if (!draft) {
      return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    }

    return NextResponse.json(draft);
  });
}

export function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withHandler(async () => {
    const { id } = await params;
    const draftId = Number(id);

    if (isNaN(draftId)) {
      return NextResponse.json({ error: "Invalid draft id" }, { status: 400 });
    }

    const body   = await req.json();
    const parsed = updateDraftSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const data = parsed.data;

    // updateMany with a version predicate is the concurrency check.
    // The WHERE clause acts as a conditional: the row is only updated
    // if both the id AND the version match what the client loaded.
    // If another request already saved (bumping the version), this matches
    // zero rows and returns count=0 without touching the record.
    const result = await prisma.draft.updateMany({
      where: { id: draftId, version: data.version },
      data: {
        title:     data.title,
        body:      data.body,
        type:      data.type,
        status:    data.status,
        tags:      data.tags,
        version:   { increment: 1 },
        updatedAt: new Date(),
      },
    });

    // count=0 means either the draft does not exist or the version did not match.
    // We fetch the current row to distinguish the two cases:
    // null => draft was deleted (404), row present => version conflict (409).
    if (result.count === 0) {
      const latest = await prisma.draft.findUnique({ where: { id: draftId } });

      if (!latest) {
        return NextResponse.json({ error: "Draft not found" }, { status: 404 });
      }

      return NextResponse.json(
        { error: "Version conflict", latest },
        { status: 409 }
      );
    }

    const updated = await prisma.draft.findUnique({ where: { id: draftId } });
    return NextResponse.json(updated);
  });
}