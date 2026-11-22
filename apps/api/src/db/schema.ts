import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const user = sqliteTable('user', {
  id: text('id').primaryKey().notNull(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  isAnonymous: integer('is_anonymous', { mode: 'boolean' }),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey().notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey().notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
  scope: text('scope'),
  idToken: text('id_token'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey().notNull(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
});

export const pet = sqliteTable(
  'pet',
  {
    id: text('id').primaryKey().notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    slot: integer('slot').notNull(),
    /** 分享链接里 /p/ 后面那段；老数据在第一次读到的时候补 */
    slug: text('slug'),
    name: text('name').notNull(),
    species: text('species').notNull(),
    breed: text('breed'),
    birthDate: text('birth_date'),
    passedDate: text('passed_date').notNull(),
    message: text('message').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    slotUnique: uniqueIndex('pet_slot_unique').on(t.slot),
    slugUnique: uniqueIndex('pet_slug_unique').on(t.slug),
    ownerIdx: index('pet_owner_idx').on(t.ownerId),
  }),
);

/** 发过的 slug 都留着：改名后旧链接还能找到它，删掉之后这个名字也不会被后来的人捡走 */
export const petSlug = sqliteTable('pet_slug', {
  slug: text('slug').primaryKey().notNull(),
  petId: text('pet_id').references(() => pet.id, { onDelete: 'set null' }),
});

export const upload = sqliteTable(
  'upload',
  {
    id: text('id').primaryKey().notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    r2Key: text('r2_key').notNull(),
    publicUrl: text('public_url').notNull(),
    originalName: text('original_name').notNull(),
    contentType: text('content_type').notNull(),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  },
  (t) => ({
    keyUnique: uniqueIndex('upload_r2_key_unique').on(t.r2Key),
    ownerIdx: index('upload_owner_idx').on(t.ownerId),
  }),
);

export const petPhoto = sqliteTable(
  'pet_photo',
  {
    id: text('id').primaryKey().notNull(),
    petId: text('pet_id')
      .notNull()
      .references(() => pet.id, { onDelete: 'cascade' }),
    uploadId: text('upload_id')
      .notNull()
      .references(() => upload.id),
    role: text('role').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    uploadUnique: uniqueIndex('pet_photo_upload_unique').on(t.uploadId),
    petPosition: uniqueIndex('pet_photo_position').on(t.petId, t.position),
  }),
);

/**
 * 访客留下的一件心意：礼物、信（计数在 letter 表里）、河灯、孔明灯、烧信。
 * pet_id 为空表示整个大厅的仪式（不写给某一只）。同一个人、同一只宠物、同一种礼物一天一件，
 * 这个唯一性由迁移里的部分索引 gesture_daily_pet 保证。
 */
export const gesture = sqliteTable(
  'gesture',
  {
    id: text('id').primaryKey().notNull(),
    petId: text('pet_id').references(() => pet.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    variant: integer('variant').notNull(),
    /** 以后给爱心 / 回话用：指向信或另一条心意 */
    refId: text('ref_id'),
    day: text('day').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    visibility: text('visibility').notNull().default('public'),
  },
  (t) => ({
    petIdx: index('gesture_pet_idx').on(t.petId, t.createdAt),
    dayIdx: index('gesture_day_idx').on(t.day, t.kind),
  }),
);

/** 访客写给一只宠物的信 */
export const letter = sqliteTable(
  'letter',
  {
    id: text('id').primaryKey().notNull(),
    petId: text('pet_id')
      .notNull()
      .references(() => pet.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    petIdx: index('letter_pet_idx').on(t.petId, t.createdAt),
  }),
);

/** 给一封信送的爱心：一个人对一封信只有一颗 */
export const letterHeart = sqliteTable(
  'letter_heart',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    letterId: text('letter_id')
      .notNull()
      .references(() => letter.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.letterId] }),
    letterIdx: index('letter_heart_letter_idx').on(t.letterId),
  }),
);

/** 回一句话：只有一层，新的在后 */
export const letterReply = sqliteTable(
  'letter_reply',
  {
    id: text('id').primaryKey().notNull(),
    letterId: text('letter_id')
      .notNull()
      .references(() => letter.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    letterIdx: index('letter_reply_letter_idx').on(t.letterId, t.createdAt),
  }),
);

/** 举报之后这封信对这位访客不再显示；行数也是给以后审核看的信号 */
export const letterHide = sqliteTable(
  'letter_hide',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    letterId: text('letter_id')
      .notNull()
      .references(() => letter.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.letterId] }),
    letterIdx: index('letter_hide_letter_idx').on(t.letterId),
  }),
);
