CREATE TABLE `letter_heart` (
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `letter_id` text NOT NULL REFERENCES `letter`(`id`) ON DELETE cascade,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`user_id`, `letter_id`)
);
CREATE INDEX `letter_heart_letter_idx` ON `letter_heart` (`letter_id`);

CREATE TABLE `letter_reply` (
  `id` text PRIMARY KEY NOT NULL,
  `letter_id` text NOT NULL REFERENCES `letter`(`id`) ON DELETE cascade,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `text` text NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX `letter_reply_letter_idx` ON `letter_reply` (`letter_id`, `created_at`);

CREATE TABLE `letter_hide` (
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `letter_id` text NOT NULL REFERENCES `letter`(`id`) ON DELETE cascade,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`user_id`, `letter_id`)
);
CREATE INDEX `letter_hide_letter_idx` ON `letter_hide` (`letter_id`);
