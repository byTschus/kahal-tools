-- Käufe pro Artikel: derselbe Artikel kann mehrmals (zu verschiedenen Daten/Preisen) gekauft werden.
-- Bisherige Kaufangaben des Artikels werden zum ersten Kauf.

-- CreateTable
CREATE TABLE `ArticlePurchase` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `articleId` VARCHAR(191) NOT NULL,
    `date` DATETIME(3) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `price` DECIMAL(10, 2) NULL,
    `currency` VARCHAR(8) NOT NULL DEFAULT 'CHF',
    `warrantyUntil` DATETIME(3) NULL,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ArticlePurchase_articleId_idx`(`articleId`),
    INDEX `ArticlePurchase_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Datenübernahme (ID abgeleitet von der Artikel-ID)
INSERT INTO `ArticlePurchase` (`id`, `tenantId`, `articleId`, `date`, `quantity`, `price`, `currency`, `warrantyUntil`)
SELECT CONCAT('pur', `id`), `tenantId`, `id`, `purchaseDate`, `quantity`, `purchasePrice`, `currency`, `warrantyUntil`
FROM `Article`
WHERE `purchaseDate` IS NOT NULL OR `purchasePrice` IS NOT NULL OR `warrantyUntil` IS NOT NULL;

-- AlterTable
ALTER TABLE `Article` DROP COLUMN `currency`,
    DROP COLUMN `purchaseDate`,
    DROP COLUMN `purchasePrice`,
    DROP COLUMN `warrantyUntil`;

-- AddForeignKey
ALTER TABLE `ArticlePurchase` ADD CONSTRAINT `ArticlePurchase_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ArticlePurchase` ADD CONSTRAINT `ArticlePurchase_articleId_fkey` FOREIGN KEY (`articleId`) REFERENCES `Article`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
