-- Baugruppen ersetzen "Teil von" (Article.parentId).
-- Bestehende Hauptartikel mit Bestandteilen werden zu einer Baugruppe mit Hauptartikel und Bestandteilen.

-- CreateTable
CREATE TABLE `ArticleGroup` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `category` VARCHAR(190) NULL,
    `subcategory` VARCHAR(190) NULL,
    `location` VARCHAR(190) NULL,
    `description` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ArticleGroup_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `Article` ADD COLUMN `groupId` VARCHAR(191) NULL;

-- Datenübernahme: eine Baugruppe pro Hauptartikel (ID abgeleitet von der Artikel-ID)
INSERT INTO `ArticleGroup` (`id`, `tenantId`, `name`, `category`, `subcategory`, `location`, `createdAt`, `updatedAt`)
SELECT CONCAT('grp', p.`id`), p.`tenantId`, p.`name`, p.`category`, p.`subcategory`, p.`location`, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM `Article` p
WHERE EXISTS (SELECT 1 FROM `Article` c WHERE c.`parentId` = p.`id`);

UPDATE `Article` SET `groupId` = CONCAT('grp', `id`) WHERE `id` IN (SELECT `parentId` FROM (SELECT DISTINCT `parentId` FROM `Article` WHERE `parentId` IS NOT NULL) x);
UPDATE `Article` SET `groupId` = CONCAT('grp', `parentId`) WHERE `parentId` IS NOT NULL;

-- DropForeignKey
ALTER TABLE `Article` DROP FOREIGN KEY `Article_parentId_fkey`;

-- DropIndex
DROP INDEX `Article_parentId_idx` ON `Article`;

-- AlterTable
ALTER TABLE `Article` DROP COLUMN `parentId`;

-- CreateIndex
CREATE INDEX `Article_groupId_idx` ON `Article`(`groupId`);

-- AddForeignKey
ALTER TABLE `Article` ADD CONSTRAINT `Article_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `ArticleGroup`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ArticleGroup` ADD CONSTRAINT `ArticleGroup_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
