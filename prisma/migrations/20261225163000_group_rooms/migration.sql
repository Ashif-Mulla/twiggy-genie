CREATE TABLE "GroupRoom" (
    "id" TEXT NOT NULL,
    "inviteHash" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GroupRoom_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GroupRoom_inviteHash_key" ON "GroupRoom"("inviteHash");
CREATE INDEX "GroupRoom_expiresAt_idx" ON "GroupRoom"("expiresAt");
CREATE INDEX "GroupRoom_hostId_idx" ON "GroupRoom"("hostId");
