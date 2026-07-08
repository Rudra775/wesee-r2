import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withHandler } from "@/lib/withHandler";

export function GET(req: NextRequest) {
  return withHandler(async () => {
    const { searchParams } = new URL(req.url);

    const search = searchParams.get("search")?.trim() || "";
    const type   = searchParams.get("type")   || "";
    const status = searchParams.get("status") || "";
    const tag    = searchParams.get("tag")    || "";

    const page     = Math.max(Number(searchParams.get("page")     || 1), 1);
    const pageSize = Math.min(Math.max(Number(searchParams.get("pageSize") || 20), 1), 100);

    const where: Prisma.DraftWhereInput = {};

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { body:  { contains: search } },
      ];
    }
    if (type)   where.type   = type;
    if (status) where.status = status;
    if (tag)    where.tags   = { contains: tag };

    const [total, drafts] = await Promise.all([
      prisma.draft.count({ where }),
      prisma.draft.findMany({
        where,
        // Compound ordering is required for stable pagination.
        // updatedAt alone is not unique — if two rows share the same timestamp,
        // their relative order is non-deterministic and items can appear on
        // multiple pages or be skipped entirely as the user pages through results.
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return NextResponse.json({
      data: drafts,
      meta: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  });
}