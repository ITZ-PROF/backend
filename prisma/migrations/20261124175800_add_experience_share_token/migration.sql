ALTER TABLE "Experience"
ADD COLUMN "shareToken" TEXT;

CREATE UNIQUE INDEX "Experience_shareToken_key"
ON "Experience"("shareToken");
