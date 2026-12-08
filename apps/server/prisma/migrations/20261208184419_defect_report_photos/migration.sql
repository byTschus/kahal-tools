-- AlterTable
ALTER TABLE `DefectReport` ADD COLUMN `itemText` VARCHAR(255) NULL,
    ADD COLUMN `reporterPhone` VARCHAR(50) NULL,
    MODIFY `articleId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `DefectReportFile` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `reportId` VARCHAR(191) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(100) NOT NULL,
    `size` INTEGER NOT NULL,
    `data` LONGBLOB NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `DefectReportFile_reportId_idx`(`reportId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DefectReportFile` ADD CONSTRAINT `DefectReportFile_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DefectReportFile` ADD CONSTRAINT `DefectReportFile_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `DefectReport`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
