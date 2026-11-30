ALTER TABLE "Experience"
ADD COLUMN "expiresAt" TIMESTAMP(3);

UPDATE "Experience" AS experience
SET "expiresAt" = COALESCE(
    (
        SELECT MAX(payment."paidAt") + INTERVAL '15 days'
        FROM "PaymentTransaction" AS payment
        WHERE payment."experienceId" = experience."id"
            AND payment."status" = 'SUCCESS'
            AND payment."paidAt" IS NOT NULL
    ),
    experience."updatedAt" + INTERVAL '15 days'
)
WHERE experience."status" IN ('ACTIVE', 'EXPIRED');

UPDATE "Experience"
SET "status" = 'EXPIRED'
WHERE "status" = 'ACTIVE'
    AND "expiresAt" <= CURRENT_TIMESTAMP;

CREATE INDEX "Experience_status_expiresAt_idx"
ON "Experience"("status", "expiresAt");
