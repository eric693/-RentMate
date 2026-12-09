-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "billingCycle" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "coTenants" JSONB,
ADD COLUMN     "creditBalance" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "fees" JSONB,
ADD COLUMN     "noteLog" JSONB,
ADD COLUMN     "openEnded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "originalEndDate" TIMESTAMP(3),
ADD COLUMN     "subsidy" JSONB,
ADD COLUMN     "terminatedAt" TIMESTAMP(3),
ADD COLUMN     "terminationNote" TEXT;

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "elecRate" DECIMAL(6,2),
ADD COLUMN     "elecSummerRate" DECIMAL(6,2),
ADD COLUMN     "feeSettings" JSONB;

-- AlterTable
ALTER TABLE "RentRecord" ADD COLUMN     "items" JSONB,
ADD COLUMN     "months" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "birthday" TIMESTAMP(3),
ADD COLUMN     "companyName" TEXT,
ADD COLUMN     "companyTaxId" TEXT,
ADD COLUMN     "emergencyPhone" TEXT,
ADD COLUMN     "mailingAddress" TEXT,
ADD COLUMN     "registeredAddress" TEXT,
ADD COLUMN     "tenantType" TEXT NOT NULL DEFAULT 'PERSON';

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "deposit" DECIMAL(10,2),
ADD COLUMN     "equipment" JSONB,
ADD COLUMN     "feeDefaults" JSONB;

-- CreateTable
CREATE TABLE "RentCredit" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "kind" TEXT NOT NULL,
    "rentRecordId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentCredit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentCredit_contractId_idx" ON "RentCredit"("contractId");

-- AddForeignKey
ALTER TABLE "RentCredit" ADD CONSTRAINT "RentCredit_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

