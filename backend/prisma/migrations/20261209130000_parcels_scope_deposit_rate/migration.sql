-- AlterTable
ALTER TABLE "AutomationSetting" ADD COLUMN     "depositRate" DECIMAL(6,3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "propertyIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Parcel" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "unitId" TEXT,
    "tenantId" TEXT,
    "recipient" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PACKAGE',
    "carrier" TEXT,
    "trackingNo" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "pickedUpBy" TEXT,
    "returnedAt" TIMESTAMP(3),
    "handledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Parcel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Parcel_userId_status_idx" ON "Parcel"("userId", "status");

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

