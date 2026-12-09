-- CreateTable
CREATE TABLE "ContractCoSigner" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "token" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "signerName" TEXT,
    "image" TEXT,
    "document" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractCoSigner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractCoSigner_token_key" ON "ContractCoSigner"("token");

-- CreateIndex
CREATE INDEX "ContractCoSigner_contractId_idx" ON "ContractCoSigner"("contractId");

-- AddForeignKey
ALTER TABLE "ContractCoSigner" ADD CONSTRAINT "ContractCoSigner_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

