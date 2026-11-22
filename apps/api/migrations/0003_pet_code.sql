ALTER TABLE `pet` ADD `code` text;
CREATE UNIQUE INDEX `pet_code_unique` ON `pet` (`code`);
