-- AlterTable
ALTER TABLE `ArticleFile` ADD COLUMN `groupId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `ArticleFile_groupId_idx` ON `ArticleFile`(`groupId`);

-- AddForeignKey
ALTER TABLE `ArticleFile` ADD CONSTRAINT `ArticleFile_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `ArticleGroup`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

