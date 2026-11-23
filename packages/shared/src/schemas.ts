import { z } from 'zod';
import { LETTER_MAX, PHOTO_ROLE, REPLY_MAX, RITUAL_KINDS, SPECIES, TRIBUTE_KINDS } from './constants';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  .or(z.literal(''))
  .optional();

export const createPetSchema = z.object({
  name: z.string().trim().min(1).max(80),
  species: z.enum(SPECIES),
  breed: z.string().trim().max(80).optional(),
  birthDate: isoDate,
  passedDate: isoDate,
  message: z.string().trim().max(2000).optional(),
  mainUploadId: z.string().uuid().optional(),
  galleryUploadIds: z.array(z.string().uuid()).max(24).optional(),
});

export const updatePetSchema = createPetSchema
  .partial()
  .extend({
    galleryUploadIds: z.array(z.string().uuid()).max(24).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'empty update' });

export const presignUploadSchema = z.object({
  originalName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().min(3).max(127),
});

export const petPhotoDtoSchema = z.object({
  id: z.string().uuid(),
  uploadId: z.string().uuid(),
  publicUrl: z.string().url(),
  role: z.enum(PHOTO_ROLE),
  position: z.number().int().nonnegative(),
});

const count = z.number().int().nonnegative();

/** 一只宠物收到的礼物和信各有多少 */
export const tributeCountsSchema = z.object({
  flower: count,
  candle: count,
  snack: count,
  toy: count,
  letter: count,
});

export const createTributeSchema = z.object({ kind: z.enum(TRIBUTE_KINDS) });
/** 河灯 / 孔明灯 / 烧信；烧信必须带宠物的 UUID，内容永远不上传 */
export const createRitualSchema = z.object({
  kind: z.enum(RITUAL_KINDS),
  petId: z.string().uuid().optional(),
});
export const createLetterSchema = z.object({ text: z.string().trim().min(1).max(LETTER_MAX) });

export const tributeDtoSchema = z.object({
  kind: z.enum(TRIBUTE_KINDS),
  variant: count,
});

export const ritualDtoSchema = z.object({
  kind: z.enum(RITUAL_KINDS),
  variant: count,
});

/** 门厅里能看到的公开仪式计数，以及这位访客今天还剩几次 */
export const hallDtoSchema = z.object({
  today: z.object({ candle: count, river: count, sky: count }),
  month: z.object({ sky: count }),
  /** 最近 7 天（含今天）的河灯数：河面的灯潮按它来 */
  week: z.object({ river: count }),
  mine: z.object({ river: count, sky: count }).nullable(),
  limits: z.object({ river: count, sky: count, fire: count }),
});

export const letterReplyDtoSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  createdAt: z.number(),
  /** 是不是当前访客写的 */
  mine: z.boolean(),
});

export const letterDtoSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  createdAt: z.number(),
  /** 是不是当前访客写的 */
  mine: z.boolean(),
  /** 这颗心是不是当前访客送的 */
  hearted: z.boolean(),
  hearts: z.number().int().nonnegative(),
  /** 只有一层回话，新的在后 */
  replies: z.array(letterReplyDtoSchema),
});

export const createReplySchema = z.object({ text: z.string().trim().min(1).max(REPLY_MAX) });

/** 星火：这位访客终身累计的心意（每天最多 cap 点），tier 是已到达的里程碑数 */
export const sparksDtoSchema = z.object({
  lifetime: count,
  today: count,
  cap: count,
  tier: count,
  next: count.nullable(),
  milestones: z.array(count),
});
export const meDtoSchema = z.object({ sparks: sparksDtoSchema });
export const heartDtoSchema = z.object({ hearts: z.number().int().nonnegative(), hearted: z.boolean() });

/** 进入纪念角时读的详情：总数、每种礼物最近若干件的外观（旧的在前）、最近的信（新的在前） */
export const petTributesDtoSchema = z.object({
  counts: tributeCountsSchema,
  gifts: z.object({
    flower: z.array(count),
    candle: z.array(count),
    snack: z.array(count),
    toy: z.array(count),
  }),
  letters: z.array(letterDtoSchema),
  /** 带了 since 才有：那之后别人留下的数量 */
  fresh: tributeCountsSchema.nullable(),
});

export const petDtoSchema = z.object({
  id: z.string().uuid(),
  /** 分享链接里 /p/ 后面那一段；重名时带 -2 这样的数字 */
  slug: z.string().min(1),
  slot: z.number().int().min(0).max(99),
  name: z.string(),
  species: z.enum(SPECIES),
  breed: z.string().nullable(),
  birthDate: z.string().nullable(),
  passedDate: z.string().nullable(),
  message: z.string().nullable(),
  /** 所有人给它的心意合计；只用来算星图亮度和柜子的暖光，不显示成等级 */
  light: count,
  photos: z.array(petPhotoDtoSchema),
  tributes: tributeCountsSchema,
  isOwner: z.boolean().optional(),
  isReal: z.literal(true),
});

export type CreatePetInput = z.infer<typeof createPetSchema>;
export type UpdatePetInput = z.infer<typeof updatePetSchema>;
export type PresignUploadInput = z.infer<typeof presignUploadSchema>;
export type PetPhotoDto = z.infer<typeof petPhotoDtoSchema>;
export type PetDto = z.infer<typeof petDtoSchema>;
export type TributeCounts = z.infer<typeof tributeCountsSchema>;
export type CreateTributeInput = z.infer<typeof createTributeSchema>;
export type CreateRitualInput = z.infer<typeof createRitualSchema>;
export type RitualDto = z.infer<typeof ritualDtoSchema>;
export type HallDto = z.infer<typeof hallDtoSchema>;
export type CreateLetterInput = z.infer<typeof createLetterSchema>;
export type TributeDto = z.infer<typeof tributeDtoSchema>;
export type LetterDto = z.infer<typeof letterDtoSchema>;
export type LetterReplyDto = z.infer<typeof letterReplyDtoSchema>;
export type CreateReplyInput = z.infer<typeof createReplySchema>;
export type HeartDto = z.infer<typeof heartDtoSchema>;
export type SparksDto = z.infer<typeof sparksDtoSchema>;
export type MeDto = z.infer<typeof meDtoSchema>;
export type PetTributesDto = z.infer<typeof petTributesDtoSchema>;