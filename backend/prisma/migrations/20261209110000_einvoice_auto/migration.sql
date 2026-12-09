-- AlterTable
ALTER TABLE "EInvoiceConfig" ADD COLUMN     "autoIssue" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoSince" TIMESTAMP(3);

