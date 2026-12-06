-- AlterTable
ALTER TABLE "TenantMessage" ADD COLUMN     "direction" TEXT NOT NULL DEFAULT 'OUT',
ADD COLUMN     "readAt" TIMESTAMP(3);
