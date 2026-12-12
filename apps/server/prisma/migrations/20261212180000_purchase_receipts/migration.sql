-- CreateTable
CREATE TABLE `PurchaseFileLink` (
    `fileId` VARCHAR(191) NOT NULL,
    `purchaseId` VARCHAR(191) NOT NULL,

    INDEX `PurchaseFileLink_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`fileId`, `purchaseId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PurchaseFileLink` ADD CONSTRAINT `PurchaseFileLink_fileId_fkey` FOREIGN KEY (`fileId`) REFERENCES `ArticleFile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PurchaseFileLink` ADD CONSTRAINT `PurchaseFileLink_purchaseId_fkey` FOREIGN KEY (`purchaseId`) REFERENCES `ArticlePurchase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Bestehende Quittungen dem Kauf zuordnen, wenn der Artikel genau einen Kauf hat (sonst bleiben sie ohne Kauf beim Artikel)
INSERT INTO `PurchaseFileLink` (`fileId`, `purchaseId`)
SELECT l.`fileId`, p.`id`
FROM `ArticleFileLink` l
JOIN `ArticlePurchase` p ON p.`articleId` = l.`articleId`
WHERE (SELECT COUNT(*) FROM `ArticlePurchase` p2 WHERE p2.`articleId` = l.`articleId`) = 1;
