-- AlterTable
ALTER TABLE `Tenant` ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD COLUMN `deletedBy` VARCHAR(190) NULL,
    ADD COLUMN `inactivityError` VARCHAR(500) NULL,
    ADD COLUMN `inactivityPurgeAt` DATETIME(3) NULL,
    ADD COLUMN `inactivityTriedAt` DATETIME(3) NULL,
    ADD COLUMN `inactivityWarnedAt` DATETIME(3) NULL,
    ADD COLUMN `lastActiveAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `purgeAt` DATETIME(3) NULL,
    ADD COLUMN `purgeStartedAt` DATETIME(3) NULL,
    ADD COLUMN `suspendReason` VARCHAR(500) NULL,
    ADD COLUMN `suspendedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `OperatorSetting` (
    `key` VARCHAR(100) NOT NULL,
    `data` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OperatorLoginToken` (
    `tokenHash` VARCHAR(64) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`tokenHash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

