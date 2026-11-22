CREATE TABLE `gesture` (
  `id` text PRIMARY KEY NOT NULL,
  `pet_id` text REFERENCES `pet`(`id`) ON DELETE cascade,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `kind` text NOT NULL,
  `variant` integer NOT NULL,
  `ref_id` text,
  `day` text NOT NULL,
  `created_at` integer NOT NULL,
  `visibility` text DEFAULT 'public' NOT NULL
);
CREATE INDEX `gesture_pet_idx` ON `gesture` (`pet_id`, `created_at`);
CREATE INDEX `gesture_day_idx` ON `gesture` (`day`, `kind`);
CREATE UNIQUE INDEX `gesture_daily_pet` ON `gesture` (`user_id`, `pet_id`, `kind`, `day`) WHERE `pet_id` IS NOT NULL;

INSERT INTO `gesture` (`id`, `user_id`, `pet_id`, `kind`, `variant`, `day`, `created_at`)
  SELECT `id`, `user_id`, `pet_id`, `kind`, `variant`, `day`, `created_at` FROM `tribute`;
DROP TABLE `tribute`;
