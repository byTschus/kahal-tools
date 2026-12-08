-- Felder Standort, Seriennummer und Neupreis entfallen (Wunsch der Gemeinde)

-- AlterTable
ALTER TABLE `Article` DROP COLUMN `location`,
    DROP COLUMN `newPrice`,
    DROP COLUMN `serialNumber`;

-- AlterTable
ALTER TABLE `ArticleGroup` DROP COLUMN `location`;

