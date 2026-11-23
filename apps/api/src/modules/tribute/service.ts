import {
  HEARTS_PER_DAY,
  LETTERS_PER_DAY,
  REPLIES_PER_DAY,
  RITUAL_LIMITS,
  RITUAL_VARIANTS,
  TRIBUTE_KINDS,
  TRIBUTE_VARIANTS,
  type HallDto,
  type HeartDto,
  type SparksDto,
  type LetterDto,
  type LetterReplyDto,
  type PetTributesDto,
  type RitualDto,
  type RitualKind,
  type TributeDto,
  type TributeKind,
} from '@paw/shared';
import { err, errorChainMatches } from '../../lib/errors';
import type { PetRepository } from '../pet/repository';
import type { LetterRow, ReplyRow, TributeRepository } from './repository';

/** 星火：每件心意的点数和每天的上限；里程碑只解锁外观 */
const SPARK_CAP = 20;
const SPARK_MILESTONES = [10, 30, 60, 100, 200];
const SPARK_WEIGHTS: Record<string, number> = {
  candle: 1,
  flower: 2,
  snack: 1,
  toy: 1,
  letter: 3,
  heart: 1,
  reply: 2,
  river: 2,
  sky: 2,
  fire: 2,
};

/** 详情里每种礼物最多带回多少件的外观、最多带回多少封信 */
const GIFTS_SHOWN = 60;
const LETTERS_SHOWN = 80;

type Clock = { now: () => number; random: () => number };

/** UTC 日期：「一天一次」按它算，不随访客的时区变 */
function dayOf(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function toReplyDto(row: ReplyRow, viewerUserId?: string | null): LetterReplyDto {
  return {
    id: row.id,
    text: row.text,
    createdAt: row.createdAt.getTime(),
    mine: !!viewerUserId && row.userId === viewerUserId,
  };
}

function toLetterDto(
  row: LetterRow,
  viewerUserId: string | null | undefined,
  heart: { count: number; hearted: boolean } | undefined,
  replies: ReplyRow[],
): LetterDto {
  return {
    id: row.id,
    text: row.text,
    createdAt: row.createdAt.getTime(),
    mine: !!viewerUserId && row.userId === viewerUserId,
    hearted: heart?.hearted ?? false,
    hearts: heart?.count ?? 0,
    replies: replies.map((reply) => toReplyDto(reply, viewerUserId)),
  };
}

function isDailyViolation(error: unknown) {
  return errorChainMatches(error, /gesture_daily_pet|UNIQUE constraint failed: gesture\./i);
}

export function createTributeService(
  repo: TributeRepository,
  petRepo: Pick<PetRepository, 'getById'>,
  clock: Clock = { now: Date.now, random: Math.random },
) {
  async function requirePet(petId: string) {
    const pet = await petRepo.getById(petId);
    if (!pet) throw err.notFound('pet_not_found');
    return pet;
  }

  return {
    /** 进入纪念角时读：总数、礼物外观、信；带了 since 再数一下那之后别人留下的 */
    async summary(petId: string, viewerUserId?: string | null, since?: number): Promise<PetTributesDto> {
      await requirePet(petId);
      const [counts, letters, fresh, ...variants] = await Promise.all([
        repo.countsForPet(petId),
        repo.recentLetters(petId, LETTERS_SHOWN),
        since === undefined ? null : repo.countsForPet(petId, new Date(since), viewerUserId ?? undefined),
        ...TRIBUTE_KINDS.map((kind) => repo.recentVariants(petId, kind, GIFTS_SHOWN)),
      ]);
      const gifts = { flower: [], candle: [], snack: [], toy: [] } as PetTributesDto['gifts'];
      // 查出来新的在前；摆进纪念角时按放入的先后，旧的在前
      TRIBUTE_KINDS.forEach((kind, i) => (gifts[kind] = [...(variants[i] ?? [])].reverse()));
      // 举报过的信对这位访客不再出现
      const hidden = await repo.hiddenFor(letters.map((row) => row.id), viewerUserId);
      const visible = letters.filter((row) => !hidden.has(row.id));
      const ids = visible.map((row) => row.id);
      const [hearts, replies] = await Promise.all([repo.heartsFor(ids, viewerUserId), repo.repliesFor(ids)]);
      return {
        counts,
        gifts,
        letters: visible.map((row) => toLetterDto(row, viewerUserId, hearts.get(row.id), replies.get(row.id) ?? [])),
        fresh,
      };
    },

    async give(userId: string, petId: string, kind: TributeKind): Promise<TributeDto> {
      await requirePet(petId);
      const now = clock.now();
      const variant = Math.floor(clock.random() * TRIBUTE_VARIANTS[kind]);
      try {
        await repo.insertTribute({ id: crypto.randomUUID(), petId, userId, kind, variant, day: dayOf(now), createdAt: new Date(now) });
      } catch (error) {
        if (isDailyViolation(error)) throw err.conflict('already_today');
        throw error;
      }
      return { kind, variant };
    },

    /** 河灯 / 孔明灯 / 烧信：只记下这件事，文字永远不上传；每天有次数上限 */
    async rite(userId: string, kind: RitualKind, petId?: string): Promise<RitualDto> {
      if (kind === 'fire' && !petId) throw err.badRequest('pet_required');
      if (petId) await requirePet(petId);
      const now = clock.now();
      const day = dayOf(now);
      const used = await repo.countUserRituals(userId, kind, day);
      if (used >= RITUAL_LIMITS[kind]) throw err.conflict('rite_limit');
      const variant = Math.floor(clock.random() * RITUAL_VARIANTS[kind]);
      await repo.insertRitual({
        id: crypto.randomUUID(),
        petId: petId ?? null,
        userId,
        kind,
        variant,
        day,
        createdAt: new Date(now),
      });
      return { kind, variant };
    },

    /** 门厅里能看到的公开计数：今天多少盏河灯、多少盏孔明灯、多少支蜡烛；带会话时还有自己用掉的次数 */
    async hall(viewerUserId?: string | null, now = clock.now()): Promise<HallDto> {
      const day = dayOf(now);
      const monthStart = `${day.slice(0, 7)}-01`;
      const weekStart = dayOf(now - 6 * 24 * 60 * 60 * 1000);
      const [candle, river, sky, skyMonth, riverWeek, mineRiver, mineSky] = await Promise.all([
        repo.countRitualsOnDay('candle', day),
        repo.countRitualsOnDay('river', day),
        repo.countRitualsOnDay('sky', day),
        repo.countRitualsSince('sky', monthStart),
        repo.countRitualsSince('river', weekStart),
        viewerUserId ? repo.countUserRituals(viewerUserId, 'river', day) : Promise.resolve(0),
        viewerUserId ? repo.countUserRituals(viewerUserId, 'sky', day) : Promise.resolve(0),
      ]);
      return {
        today: { candle, river, sky },
        month: { sky: skyMonth },
        week: { river: riverWeek },
        mine: viewerUserId ? { river: mineRiver, sky: mineSky } : null,
        limits: { ...RITUAL_LIMITS },
      };
    },

    /** 星火：终身累计；每天最多 CAP 点，到了也只算 CAP */
    async sparks(userId: string, now = clock.now()): Promise<SparksDto> {
      const rows = await repo.sparkDays(userId);
      const days = new Map<string, number>();
      for (const row of rows) {
        const weight = SPARK_WEIGHTS[row.kind] ?? 1;
        days.set(row.day, (days.get(row.day) ?? 0) + weight * row.c);
      }
      let lifetime = 0;
      for (const raw of days.values()) lifetime += Math.min(SPARK_CAP, raw);
      const todayRaw = days.get(dayOf(now)) ?? 0;
      const tier = SPARK_MILESTONES.filter((m) => lifetime >= m).length;
      const next = SPARK_MILESTONES.find((m) => lifetime < m) ?? null;
      return { lifetime, today: Math.min(SPARK_CAP, todayRaw), cap: SPARK_CAP, tier, next, milestones: SPARK_MILESTONES };
    },

    /** 送 / 收回一颗爱心；每天最多 HEARTS_PER_DAY 颗 */
    async heart(userId: string, letterId: string, on: boolean): Promise<HeartDto> {
      const row = await repo.getLetter(letterId);
      if (!row) throw err.notFound('letter_not_found');
      const now = clock.now();
      if (on) {
        const dayStart = new Date(`${dayOf(now)}T00:00:00.000Z`);
        if ((await repo.countHeartsSince(userId, dayStart)) >= HEARTS_PER_DAY) throw err.conflict('heart_limit');
        await repo.addHeart(userId, letterId, new Date(now));
      } else {
        await repo.removeHeart(userId, letterId);
      }
      return { hearts: await repo.heartCount(letterId), hearted: on };
    },

    /** 回一句话：只有一层，每天最多 REPLIES_PER_DAY 条 */
    async reply(userId: string, letterId: string, text: string): Promise<LetterReplyDto> {
      const row = await repo.getLetter(letterId);
      if (!row) throw err.notFound('letter_not_found');
      const now = clock.now();
      const dayStart = new Date(`${dayOf(now)}T00:00:00.000Z`);
      if ((await repo.countRepliesSince(userId, dayStart)) >= REPLIES_PER_DAY) throw err.conflict('reply_limit');
      const reply: ReplyRow = { id: crypto.randomUUID(), letterId, userId, text, createdAt: new Date(now) };
      await repo.insertReply(reply);
      return toReplyDto(reply, userId);
    },

    /** 举报 / 屏蔽：这封信对这位访客不再显示 */
    async report(userId: string, letterId: string): Promise<void> {
      const row = await repo.getLetter(letterId);
      if (!row) throw err.notFound('letter_not_found');
      await repo.hideLetter(userId, letterId, new Date(clock.now()));
    },

    async writeLetter(userId: string, petId: string, text: string): Promise<LetterDto> {
      await requirePet(petId);
      const now = clock.now();
      const dayStart = new Date(`${dayOf(now)}T00:00:00.000Z`);
      if ((await repo.countLettersSince(petId, userId, dayStart)) >= LETTERS_PER_DAY) throw err.conflict('letter_limit');
      const row: LetterRow = { id: crypto.randomUUID(), petId, userId, text, createdAt: new Date(now) };
      await repo.insertLetter(row);
      return toLetterDto(row, userId, undefined, []);
    },

    /** 写信的人自己，或者这只宠物的主人，可以把信拿掉 */
    async removeLetter(userId: string, petId: string, letterId: string): Promise<void> {
      const pet = await requirePet(petId);
      const row = await repo.getLetter(letterId);
      if (!row || row.petId !== petId) throw err.notFound('letter_not_found');
      if (row.userId !== userId && pet.ownerId !== userId) throw err.forbidden();
      await repo.deleteLetter(letterId);
    },
  };
}

export type TributeService = ReturnType<typeof createTributeService>;
