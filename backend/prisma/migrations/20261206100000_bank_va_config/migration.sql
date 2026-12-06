-- CreateTable
CREATE TABLE "BankVaConfig" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "length" INTEGER NOT NULL,
    "checkMethod" TEXT NOT NULL DEFAULT 'NONE',
    "weights" TEXT NOT NULL DEFAULT '',
    "nextSerial" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankVaConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankVaConfig_userId_bank_key" ON "BankVaConfig"("userId", "bank");

-- CreateIndex
CREATE UNIQUE INDEX "BankVaConfig_bank_prefix_key" ON "BankVaConfig"("bank", "prefix");

-- AddForeignKey
ALTER TABLE "BankVaConfig" ADD CONSTRAINT "BankVaConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
