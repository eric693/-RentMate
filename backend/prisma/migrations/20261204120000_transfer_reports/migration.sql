-- CreateEnum
CREATE TYPE "TransferReportStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "payToken" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "bankInfo" TEXT;

-- CreateTable
CREATE TABLE "TransferReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rentRecordId" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "transferDate" TIMESTAMP(3) NOT NULL,
    "last5" TEXT,
    "screenshot" TEXT,
    "note" TEXT,
    "status" "TransferReportStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransferReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TransferReport_userId_status_idx" ON "TransferReport"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_payToken_key" ON "Tenant"("payToken");

-- AddForeignKey
ALTER TABLE "TransferReport" ADD CONSTRAINT "TransferReport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferReport" ADD CONSTRAINT "TransferReport_rentRecordId_fkey" FOREIGN KEY ("rentRecordId") REFERENCES "RentRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

