-- CreateTable
CREATE TABLE "LineChannel" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "channelSecret" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "webhookKey" TEXT NOT NULL,
    "basicId" TEXT,
    "displayName" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineChannel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LineChannel_userId_key" ON "LineChannel"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LineChannel_webhookKey_key" ON "LineChannel"("webhookKey");

-- AddForeignKey
ALTER TABLE "LineChannel" ADD CONSTRAINT "LineChannel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
