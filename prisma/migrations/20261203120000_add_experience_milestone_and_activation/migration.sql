ALTER TABLE "Experience"
ADD COLUMN "milestone" TEXT,
ADD COLUMN "activatedAt" TIMESTAMP(3);

-- Experiences that already went live: use the confirmed payment time, or derive it from the
-- 15-day expiry that activation set.
UPDATE "Experience" AS experience
SET "activatedAt" = COALESCE(
    (
        SELECT MAX(payment."paidAt")
        FROM "PaymentTransaction" AS payment
        WHERE payment."experienceId" = experience."id"
            AND payment."status" = 'SUCCESS'
            AND payment."paidAt" IS NOT NULL
    ),
    experience."expiresAt" - INTERVAL '15 days'
)
WHERE experience."status" IN ('ACTIVE', 'EXPIRED')
    AND experience."expiresAt" IS NOT NULL;
