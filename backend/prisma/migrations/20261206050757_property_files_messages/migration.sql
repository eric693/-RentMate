-- CreateTable
CREATE TABLE "PropertyFile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "name" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "senderId" TEXT,
    "tenantId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "attachments" JSONB,
    "sent" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropertyFile_propertyId_idx" ON "PropertyFile"("propertyId");

-- CreateIndex
CREATE INDEX "TenantMessage_userId_createdAt_idx" ON "TenantMessage"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "TenantMessage_tenantId_idx" ON "TenantMessage"("tenantId");

-- AddForeignKey
ALTER TABLE "PropertyFile" ADD CONSTRAINT "PropertyFile_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyFile" ADD CONSTRAINT "PropertyFile_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantMessage" ADD CONSTRAINT "TenantMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
