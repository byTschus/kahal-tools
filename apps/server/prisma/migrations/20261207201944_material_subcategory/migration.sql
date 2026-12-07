-- DropForeignKey
ALTER TABLE `Article` DROP FOREIGN KEY `Article_tenantId_fkey`;

-- DropIndex
DROP INDEX `Article_tenantId_category_idx` ON `Article`;

-- AlterTable
ALTER TABLE `Article` ADD COLUMN `subcategory` VARCHAR(190) NULL;

-- CreateIndex
CREATE INDEX `Article_tenantId_category_subcategory_idx` ON `Article`(`tenantId`, `category`, `subcategory`);

-- AddForeignKey
ALTER TABLE `Article` ADD CONSTRAINT `Article_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
