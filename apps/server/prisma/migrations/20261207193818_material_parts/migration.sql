-- AlterTable
ALTER TABLE `Article` ADD COLUMN `parentId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `ArticleFile` MODIFY `articleId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `ArticleFileLink` (
    `fileId` VARCHAR(191) NOT NULL,
    `articleId` VARCHAR(191) NOT NULL,

    INDEX `ArticleFileLink_articleId_idx`(`articleId`),
    PRIMARY KEY (`fileId`, `articleId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Article_parentId_idx` ON `Article`(`parentId`);

-- AddForeignKey
ALTER TABLE `Article` ADD CONSTRAINT `Article_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `Article`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ArticleFileLink` ADD CONSTRAINT `ArticleFileLink_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `ArticleFile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ArticleFileLink` ADD CONSTRAINT `ArticleFileLink_articleId_fkey` FOREIGN KEY (`articleId`) REFERENCES `Article`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Bestehende Quittungen/Dateien: Verknüpfung übernehmen, danach hängen nur noch Bilder direkt am Artikel
INSERT INTO `ArticleFileLink` (`fileId`, `articleId`)
SELECT `id`, `articleId` FROM `ArticleFile` WHERE `kind` <> 'image' AND `articleId` IS NOT NULL;
UPDATE `ArticleFile` SET `articleId` = NULL WHERE `kind` <> 'image';
