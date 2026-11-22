ALTER TABLE `pet` ADD `slug` text;
CREATE UNIQUE INDEX `pet_slug_unique` ON `pet` (`slug`);

CREATE TABLE `pet_slug` (
  `slug` text PRIMARY KEY NOT NULL,
  `pet_id` text REFERENCES `pet`(`id`) ON DELETE SET NULL
);

DROP INDEX IF EXISTS `pet_code_unique`;
ALTER TABLE `pet` DROP COLUMN `code`;
