-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "VirtualAccount" ADD COLUMN     "bankName" TEXT;

-- CreateIndex
CREATE INDEX "Payment_userId_status_idx" ON "Payment"("userId", "status");


-- Backfill：已對到合約的入帳補上房東 id
UPDATE "Payment" p SET "userId" = pr."userId"
FROM "Contract" c JOIN "Unit" u ON u."id" = c."unitId" JOIN "Property" pr ON pr."id" = u."propertyId"
WHERE p."contractId" = c."id" AND p."userId" IS NULL;
