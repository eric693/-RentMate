-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "invoiceProfile" JSONB;

-- CreateTable
CREATE TABLE "EInvoiceConfig" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'TEST',
    "sellerName" TEXT,
    "sellerUbn" TEXT,
    "merchantId" TEXT,
    "credentials" TEXT,
    "testOk" BOOLEAN,
    "testedAt" TIMESTAMP(3),
    "testMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoiceConfig_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EInvoice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contractId" TEXT,
    "tenantId" TEXT,
    "kind" TEXT NOT NULL,
    "provider" TEXT,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "relateNo" TEXT NOT NULL,
    "invoiceNo" TEXT,
    "randomNum" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "buyerType" TEXT NOT NULL DEFAULT 'PERSON',
    "buyerName" TEXT NOT NULL,
    "buyerUbn" TEXT,
    "buyerEmail" TEXT,
    "buyerAddress" TEXT,
    "carrierType" TEXT,
    "carrierNum" TEXT,
    "loveCode" TEXT,
    "printFlag" BOOLEAN NOT NULL DEFAULT false,
    "salesAmount" INTEGER NOT NULL,
    "taxAmount" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL,
    "allowanceTotal" INTEGER NOT NULL DEFAULT 0,
    "errorMsg" TEXT,
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "raw" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceLink" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "rentRecordId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "EInvoiceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceAllowance" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "allowanceNo" TEXT,
    "amount" INTEGER NOT NULL,
    "taxAmount" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EInvoiceAllowance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EInvoice_relateNo_key" ON "EInvoice"("relateNo");

-- CreateIndex
CREATE INDEX "EInvoice_userId_createdAt_idx" ON "EInvoice"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "EInvoice_contractId_idx" ON "EInvoice"("contractId");

-- CreateIndex
CREATE INDEX "EInvoiceLink_rentRecordId_idx" ON "EInvoiceLink"("rentRecordId");

-- AddForeignKey
ALTER TABLE "EInvoiceLink" ADD CONSTRAINT "EInvoiceLink_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "EInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceLink" ADD CONSTRAINT "EInvoiceLink_rentRecordId_fkey" FOREIGN KEY ("rentRecordId") REFERENCES "RentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceAllowance" ADD CONSTRAINT "EInvoiceAllowance_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "EInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

