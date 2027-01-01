-- AlterTable
ALTER TABLE `Tenant` ADD COLUMN `country` VARCHAR(2) NULL,
    ADD COLUMN `language` VARCHAR(2) NULL;

-- AlterTable
ALTER TABLE `User` ADD COLUMN `language` VARCHAR(2) NULL;
