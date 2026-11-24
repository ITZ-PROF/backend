CREATE TYPE "ExperienceStatus" AS ENUM ('DRAFT', 'PENDING_PAYMENT', 'ACTIVE', 'EXPIRED');

CREATE TABLE "Experience" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "creatorName" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientRelationship" TEXT,
    "occasion" TEXT NOT NULL,
    "heartfeltMessage" TEXT NOT NULL,
    "quoteText" TEXT,
    "selectedColor" TEXT NOT NULL DEFAULT 'purple',
    "themeMode" TEXT NOT NULL DEFAULT 'dark',
    "paymentPhone" TEXT,
    "paymentProvider" TEXT,
    "status" "ExperienceStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Experience_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Experience_creatorId_createdAt_idx"
ON "Experience"("creatorId", "createdAt");

ALTER TABLE "Experience"
ADD CONSTRAINT "Experience_creatorId_fkey"
FOREIGN KEY ("creatorId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
