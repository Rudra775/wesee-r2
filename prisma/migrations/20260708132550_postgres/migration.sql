-- CreateTable
CREATE TABLE "public"."Draft" (
    "id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "tags" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Draft_status_idx" ON "public"."Draft"("status");

-- CreateIndex
CREATE INDEX "Draft_type_idx" ON "public"."Draft"("type");

-- CreateIndex
CREATE INDEX "Draft_updatedAt_idx" ON "public"."Draft"("updatedAt");
