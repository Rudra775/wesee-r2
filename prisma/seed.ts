import { PrismaClient } from "@prisma/client";
import { readFile } from "fs/promises";
import path from "path";

const prisma = new PrismaClient({});

type SeedDraft = {
  id: number;
  title: string;
  type: string;
  body: string;
  tags: string[];
  author: string;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

async function main() {
  const filePath = path.join(process.cwd(), "data", "seed_drafts.json");

  const raw = await readFile(filePath, "utf8");
  const drafts: SeedDraft[] = JSON.parse(raw);

  await prisma.draft.deleteMany();

  await prisma.draft.createMany({
    data: drafts.map((draft) => ({
      id: draft.id,
      title: draft.title,
      body: draft.body,
      type: draft.type,
      status: draft.status,
      author: draft.author,
      tags: draft.tags.join(","),
      version: draft.version,
      createdAt: new Date(draft.createdAt),
      updatedAt: new Date(draft.updatedAt),
    })),
  });

  console.log(`Seeded ${drafts.length} drafts`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });