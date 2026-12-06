-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "moveOutNoticeAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "lineInviteRemindedAt" TIMESTAMP(3),
ADD COLUMN     "moveInGuideSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "meterLastReading" DECIMAL(10,1);

-- CreateTable
CREATE TABLE "AutomationSetting" (
    "userId" TEXT NOT NULL,
    "flags" JSONB NOT NULL DEFAULT '{}',
    "meterPrice" DECIMAL(6,2),
    "meterDay" INTEGER NOT NULL DEFAULT 25,
    "moveInGuide" JSONB NOT NULL DEFAULT '[]',
    "moveOutGuide" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationSetting_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "MeterReading" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "reading" DECIMAL(10,1) NOT NULL,
    "prevReading" DECIMAL(10,1),
    "kwh" DECIMAL(10,1),
    "unitPrice" DECIMAL(6,2),
    "amount" DECIMAL(10,2),
    "photo" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rentRecordId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MeterReading_userId_status_idx" ON "MeterReading"("userId", "status");

-- CreateIndex
CREATE INDEX "MeterReading_unitId_period_idx" ON "MeterReading"("unitId", "period");

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

