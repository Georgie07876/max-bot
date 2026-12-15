-- CreateTable
CREATE TABLE "MenuAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "menuId" TEXT NOT NULL,
    "adminName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "MenuAuditLog_menuId_idx" ON "MenuAuditLog"("menuId");

-- CreateIndex
CREATE INDEX "MenuAuditLog_createdAt_idx" ON "MenuAuditLog"("createdAt");
