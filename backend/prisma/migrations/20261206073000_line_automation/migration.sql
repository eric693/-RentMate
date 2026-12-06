-- AlterEnum
ALTER TYPE "ContractStatus" ADD VALUE 'PENDING';

-- AlterTable
ALTER TABLE "CalendarEvent" ADD COLUMN     "maintenanceId" TEXT;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "renewalAskedAt" TIMESTAMP(3),
ADD COLUMN     "renewalStatus" TEXT,
ADD COLUMN     "renewedFromId" TEXT;

-- AlterTable
ALTER TABLE "MaintenanceRequest" ADD COLUMN     "ratedAt" TIMESTAMP(3),
ADD COLUMN     "rating" INTEGER,
ADD COLUMN     "scheduledAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LineSession" (
    "key" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineSession_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Contract_renewedFromId_key" ON "Contract"("renewedFromId");

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_renewedFromId_fkey" FOREIGN KEY ("renewedFromId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

