CREATE TYPE "PaymentTransactionStatus" AS ENUM ('INITIALIZING', 'PENDING', 'SUCCESS', 'FAILED');

CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "experienceId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" "PaymentTransactionStatus" NOT NULL DEFAULT 'INITIALIZING',
    "channel" TEXT,
    "gatewayTransactionId" TEXT,
    "authorizationUrl" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentTransaction_reference_key" ON "PaymentTransaction"("reference");
CREATE UNIQUE INDEX "PaymentTransaction_gatewayTransactionId_key" ON "PaymentTransaction"("gatewayTransactionId");
CREATE INDEX "PaymentTransaction_experienceId_createdAt_idx" ON "PaymentTransaction"("experienceId", "createdAt");

ALTER TABLE "PaymentTransaction"
ADD CONSTRAINT "PaymentTransaction_experienceId_fkey"
FOREIGN KEY ("experienceId") REFERENCES "Experience"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
