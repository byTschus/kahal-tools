-- Felder "Garantie bis" und "Händler, Rechnung" der Käufe entfallen (Wunsch der Gemeinde)

-- AlterTable
ALTER TABLE `ArticlePurchase` DROP COLUMN `note`,
    DROP COLUMN `warrantyUntil`;
