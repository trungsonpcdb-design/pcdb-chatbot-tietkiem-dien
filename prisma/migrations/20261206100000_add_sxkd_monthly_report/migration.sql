-- CreateTable
CREATE TABLE IF NOT EXISTS "SxkdMonthlyReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodMonth" INTEGER NOT NULL,
    "periodYear" INTEGER NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "dataUpdatedTo" DATETIME NOT NULL,
    "markdown" TEXT NOT NULL,
    "blobUrl" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SxkdMonthlyReport_periodMonth_periodYear_key" ON "SxkdMonthlyReport"("periodMonth", "periodYear");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SxkdMonthlyReport_periodYear_periodMonth_idx" ON "SxkdMonthlyReport"("periodYear", "periodMonth");
