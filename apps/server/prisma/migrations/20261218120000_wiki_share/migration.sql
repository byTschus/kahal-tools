-- AlterTable
ALTER TABLE `WikiPage` ADD COLUMN `shareToken` VARCHAR(64) NULL,
    ADD COLUMN `sharedAt` DATETIME(3) NULL,
    ADD COLUMN `sharedBy` VARCHAR(190) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `WikiPage_shareToken_key` ON `WikiPage`(`shareToken`);

