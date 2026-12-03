ALTER TABLE "Experience"
ADD COLUMN "firstOpenedAt" TIMESTAMP(3);

-- Gifts that were already live may have been opened already, but no open was recorded.
-- Use the go-live date so their letter date doesn't jump to whenever they're next viewed.
UPDATE "Experience"
SET "firstOpenedAt" = "activatedAt"
WHERE "status" IN ('ACTIVE', 'EXPIRED')
    AND "activatedAt" IS NOT NULL;
