-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "chargeTo" TEXT NOT NULL DEFAULT 'SELF';

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "ownerId" TEXT;

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdBy" TEXT,
    "assigneeId" TEXT,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "propertyId" TEXT,
    "unitId" TEXT,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "repeat" TEXT NOT NULL DEFAULT 'NONE',
    "repeatEvery" INTEGER NOT NULL DEFAULT 1,
    "repeatUntil" TIMESTAMP(3),
    "seriesId" TEXT,
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Owner" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "idNumber" TEXT,
    "address" TEXT,
    "bankName" TEXT,
    "bankCode" TEXT,
    "bankAccount" TEXT,
    "accountName" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'MANAGED',
    "feeType" TEXT NOT NULL DEFAULT 'PERCENT',
    "feeRate" DECIMAL(5,2),
    "fixedFee" DECIMAL(10,2),
    "masterRent" DECIMAL(10,2),
    "payDay" INTEGER NOT NULL DEFAULT 10,
    "contractStart" TIMESTAMP(3),
    "contractEnd" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Owner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerStatement" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "rentDue" DECIMAL(12,2) NOT NULL,
    "rentCollected" DECIMAL(12,2) NOT NULL,
    "managementFee" DECIMAL(12,2) NOT NULL,
    "masterRent" DECIMAL(12,2) NOT NULL,
    "ownerExpenses" DECIMAL(12,2) NOT NULL,
    "adjustment" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "payable" DECIMAL(12,2) NOT NULL,
    "companyIncome" DECIMAL(12,2) NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentGatewayConfig" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ECPAY',
    "mode" TEXT NOT NULL DEFAULT 'TEST',
    "merchantId" TEXT,
    "credentials" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "methods" JSONB NOT NULL DEFAULT '["CREDIT","ATM"]',
    "prepaidTopup" BOOLEAN NOT NULL DEFAULT false,
    "testOk" BOOLEAN,
    "testedAt" TIMESTAMP(3),
    "testMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentGatewayConfig_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contractId" TEXT,
    "unitId" TEXT,
    "purpose" TEXT NOT NULL,
    "rentRecordIds" JSONB NOT NULL DEFAULT '[]',
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ECPAY',
    "mode" TEXT NOT NULL DEFAULT 'TEST',
    "merchantTradeNo" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "tradeNo" TEXT,
    "bankCode" TEXT,
    "vAccount" TEXT,
    "paymentNo" TEXT,
    "expireAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "message" TEXT,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Task_userId_status_dueDate_idx" ON "Task"("userId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "Task_seriesId_idx" ON "Task"("seriesId");

-- CreateIndex
CREATE INDEX "Owner_userId_idx" ON "Owner"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerStatement_ownerId_year_month_key" ON "OwnerStatement"("ownerId", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_merchantTradeNo_key" ON "OnlineOrder"("merchantTradeNo");

-- CreateIndex
CREATE INDEX "OnlineOrder_userId_createdAt_idx" ON "OnlineOrder"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "OnlineOrder_tenantId_createdAt_idx" ON "OnlineOrder"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Owner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerStatement" ADD CONSTRAINT "OwnerStatement_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Owner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

