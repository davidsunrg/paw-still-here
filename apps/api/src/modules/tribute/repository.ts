import { TRIBUTE_KINDS, type RitualKind, type TributeCounts, type TributeKind } from '@paw/shared';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { gesture, letter, letterHeart, letterHide, letterReply } from '../../db/schema';

export type TributeRow = {
  id: string;
  petId: string;
  userId: string;
  kind: string;
  variant: number;
  day: string;
  createdAt: Date;
};

export type RitualRow = {
  id: string;
  petId: string | null;
  userId: string;
  kind: RitualKind;
  variant: number;
  day: string;
  createdAt: Date;
};

export type LetterRow = {
  id: string;
  petId: string;
  userId: string;
  text: string;
  createdAt: Date;
};

export type ReplyRow = {
  id: string;
  letterId: string;
  userId: string;
  text: string;
  createdAt: Date;
};

const GIFTS = [...TRIBUTE_KINDS];

export function emptyCounts(): TributeCounts {
  return { flower: 0, candle: 0, snack: 0, toy: 0, letter: 0 };
}

function isKind(kind: string): kind is TributeKind {
  return (TRIBUTE_KINDS as readonly string[]).includes(kind);
}

export function createTributeRepository(db: Db) {
  return {
    /** 照片墙用：所有宠物各收到多少礼物和信，两条分组查询 */
    async countsByPet(): Promise<Map<string, TributeCounts>> {
      const [gifts, letters] = await Promise.all([
        db
          .select({ petId: gesture.petId, kind: gesture.kind, c: sql<number>`count(*)` })
          .from(gesture)
          .where(inArray(gesture.kind, GIFTS))
          .groupBy(gesture.petId, gesture.kind),
        db
          .select({ petId: letter.petId, c: sql<number>`count(*)` })
          .from(letter)
          .groupBy(letter.petId),
      ]);
      const out = new Map<string, TributeCounts>();
      const of = (petId: string | null) => {
        if (!petId) return emptyCounts();
        let counts = out.get(petId);
        if (!counts) out.set(petId, (counts = emptyCounts()));
        return counts;
      };
      for (const row of gifts) if (isKind(row.kind)) of(row.petId)[row.kind] = Number(row.c);
      for (const row of letters) of(row.petId).letter = Number(row.c);
      return out;
    },

    /**
     * 一只宠物的数量。传了 since 就只数那之后的；再传 exceptUserId 就不数这个人自己留的
     * （主人回来时看的是别人留下了什么）。
     */
    async countsForPet(petId: string, since?: Date, exceptUserId?: string): Promise<TributeCounts> {
      const giftWhere = and(
        eq(gesture.petId, petId),
        inArray(gesture.kind, GIFTS),
        since ? gt(gesture.createdAt, since) : undefined,
        exceptUserId ? ne(gesture.userId, exceptUserId) : undefined,
      );
      const letterWhere = and(
        eq(letter.petId, petId),
        since ? gt(letter.createdAt, since) : undefined,
        exceptUserId ? ne(letter.userId, exceptUserId) : undefined,
      );
      const [gifts, letters] = await Promise.all([
        db.select({ kind: gesture.kind, c: sql<number>`count(*)` }).from(gesture).where(giftWhere).groupBy(gesture.kind),
        db.select({ c: sql<number>`count(*)` }).from(letter).where(letterWhere),
      ]);
      const counts = emptyCounts();
      for (const row of gifts) if (isKind(row.kind)) counts[row.kind] = Number(row.c);
      counts.letter = Number(letters[0]?.c ?? 0);
      return counts;
    },

    /** 某一种礼物最近的若干件的外观，新的在前 */
    async recentVariants(petId: string, kind: TributeKind, limit: number): Promise<number[]> {
      const rows = await db
        .select({ variant: gesture.variant })
        .from(gesture)
        .where(and(eq(gesture.petId, petId), eq(gesture.kind, kind)))
        .orderBy(desc(gesture.createdAt))
        .limit(limit);
      return rows.map((row) => row.variant);
    },

    /** 星图 / 柜子的暖光：所有人给每只宠物的心意加权合计；信按 gesture 之外的表另算 */
    async lightByPet(): Promise<Map<string, number>> {
      const [rituals, letters] = await Promise.all([
        db
          .select({
            petId: gesture.petId,
            light: sql<number>`sum(case when ${gesture.kind} in ('river', 'letter') then 2 else 1 end)`,
          })
          .from(gesture)
          .where(isNotNull(gesture.petId))
          .groupBy(gesture.petId),
        db.select({ petId: letter.petId, c: sql<number>`count(*)` }).from(letter).groupBy(letter.petId),
      ]);
      const out = new Map<string, number>();
      for (const row of rituals) if (row.petId) out.set(row.petId, Number(row.light));
      for (const row of letters) out.set(row.petId, (out.get(row.petId) ?? 0) + Number(row.c) * 2);
      return out;
    },

    /** 一封信的爱心总数、以及这位访客送没送过 */
    async heartsFor(letterIds: string[], viewerId?: string | null): Promise<Map<string, { count: number; hearted: boolean }>> {
      if (!letterIds.length) return new Map();
      const [counts, mine] = await Promise.all([
        db
          .select({ letterId: letterHeart.letterId, c: sql<number>`count(*)` })
          .from(letterHeart)
          .where(inArray(letterHeart.letterId, letterIds))
          .groupBy(letterHeart.letterId),
        viewerId
          ? db
              .select({ letterId: letterHeart.letterId })
              .from(letterHeart)
              .where(and(inArray(letterHeart.letterId, letterIds), eq(letterHeart.userId, viewerId)))
          : Promise.resolve([] as Array<{ letterId: string }>),
      ]);
      const out = new Map<string, { count: number; hearted: boolean }>();
      for (const row of counts) out.set(row.letterId, { count: Number(row.c), hearted: false });
      for (const row of mine) {
        const hit = out.get(row.letterId) ?? { count: 0, hearted: false };
        hit.hearted = true;
        out.set(row.letterId, hit);
      }
      return out;
    },

    /** 每封信的回话，新的在后 */
    async repliesFor(letterIds: string[]): Promise<Map<string, ReplyRow[]>> {
      if (!letterIds.length) return new Map();
      const rows = await db
        .select()
        .from(letterReply)
        .where(inArray(letterReply.letterId, letterIds))
        .orderBy(asc(letterReply.createdAt));
      const out = new Map<string, ReplyRow[]>();
      for (const row of rows) {
        const list = out.get(row.letterId) ?? [];
        list.push(row);
        out.set(row.letterId, list);
      }
      return out;
    },

    /**
     * 星火账本：这位访客每天做了多少件事（按天、按种类分组）。
     * 礼物和仪式在 gesture；信、爱心、回话在各自的表里，这里合成一份。
     */
    async sparkDays(userId: string): Promise<Array<{ day: string; kind: string; c: number }>> {
      const letterDay = sql<string>`date(${letter.createdAt} / 1000, 'unixepoch')`;
      const heartDay = sql<string>`date(${letterHeart.createdAt} / 1000, 'unixepoch')`;
      const replyDay = sql<string>`date(${letterReply.createdAt} / 1000, 'unixepoch')`;
      const [gestures, letters, hearts, replies] = await Promise.all([
        db
          .select({ day: gesture.day, kind: gesture.kind, c: sql<number>`count(*)` })
          .from(gesture)
          .where(eq(gesture.userId, userId))
          .groupBy(gesture.day, gesture.kind),
        db
          .select({ day: letterDay, c: sql<number>`count(*)` })
          .from(letter)
          .where(eq(letter.userId, userId))
          .groupBy(letterDay),
        db
          .select({ day: heartDay, c: sql<number>`count(*)` })
          .from(letterHeart)
          .where(eq(letterHeart.userId, userId))
          .groupBy(heartDay),
        db
          .select({ day: replyDay, c: sql<number>`count(*)` })
          .from(letterReply)
          .where(eq(letterReply.userId, userId))
          .groupBy(replyDay),
      ]);
      return [
        ...gestures.map((row) => ({ day: row.day, kind: row.kind, c: Number(row.c) })),
        ...letters.map((row) => ({ day: row.day, kind: 'letter', c: Number(row.c) })),
        ...hearts.map((row) => ({ day: row.day, kind: 'heart', c: Number(row.c) })),
        ...replies.map((row) => ({ day: row.day, kind: 'reply', c: Number(row.c) })),
      ];
    },

    /** 这位访客举报过、不该再看到的信 */
    async hiddenFor(letterIds: string[], viewerId?: string | null): Promise<Set<string>> {
      if (!viewerId || !letterIds.length) return new Set();
      const rows = await db
        .select({ letterId: letterHide.letterId })
        .from(letterHide)
        .where(and(eq(letterHide.userId, viewerId), inArray(letterHide.letterId, letterIds)));
      return new Set(rows.map((row) => row.letterId));
    },

    async addHeart(userId: string, letterId: string, at: Date) {
      await db.insert(letterHeart).values({ userId, letterId, createdAt: at }).onConflictDoNothing();
    },

    async removeHeart(userId: string, letterId: string) {
      await db.delete(letterHeart).where(and(eq(letterHeart.userId, userId), eq(letterHeart.letterId, letterId)));
    },

    async heartCount(letterId: string): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(letterHeart)
        .where(eq(letterHeart.letterId, letterId));
      return Number(row?.c ?? 0);
    },

    async countHeartsSince(userId: string, since: Date): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(letterHeart)
        .where(and(eq(letterHeart.userId, userId), gte(letterHeart.createdAt, since)));
      return Number(row?.c ?? 0);
    },

    async insertReply(row: ReplyRow) {
      await db.insert(letterReply).values(row);
    },

    async countRepliesSince(userId: string, since: Date): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(letterReply)
        .where(and(eq(letterReply.userId, userId), gte(letterReply.createdAt, since)));
      return Number(row?.c ?? 0);
    },

    async hideLetter(userId: string, letterId: string, at: Date) {
      await db.insert(letterHide).values({ userId, letterId, createdAt: at }).onConflictDoNothing();
    },

    async recentLetters(petId: string, limit: number): Promise<LetterRow[]> {
      return db.select().from(letter).where(eq(letter.petId, petId)).orderBy(desc(letter.createdAt)).limit(limit);
    },

    /** 当天已经送过同一种时，唯一索引会让这里抛错 */
    async insertTribute(row: TributeRow) {
      await db.insert(gesture).values({ ...row, refId: null, visibility: 'public' });
    },

    async insertRitual(row: RitualRow) {
      await db.insert(gesture).values({ ...row, refId: null, visibility: 'public' });
    },

    /** 这个人今天已经做过几次同一种仪式 */
    async countUserRituals(userId: string, kind: RitualKind, day: string): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(gesture)
        .where(and(eq(gesture.userId, userId), eq(gesture.kind, kind), eq(gesture.day, day)));
      return Number(row?.c ?? 0);
    },

    /** 所有人今天做了几次某种仪式（河灯、孔明灯、蜡烛的公开计数） */
    async countRitualsOnDay(kind: string, day: string): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(gesture)
        .where(and(eq(gesture.kind, kind), eq(gesture.day, day)));
      return Number(row?.c ?? 0);
    },

    /** 从某一天起（含）所有人做了几次某种仪式，用来数这个月的孔明灯 */
    async countRitualsSince(kind: string, fromDay: string): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(gesture)
        .where(and(eq(gesture.kind, kind), gte(gesture.day, fromDay)));
      return Number(row?.c ?? 0);
    },

    async countLettersSince(petId: string, userId: string, since: Date): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(letter)
        .where(and(eq(letter.petId, petId), eq(letter.userId, userId), gte(letter.createdAt, since)));
      return Number(row?.c ?? 0);
    },

    async insertLetter(row: LetterRow) {
      await db.insert(letter).values(row);
    },

    async getLetter(id: string): Promise<LetterRow | null> {
      const [row] = await db.select().from(letter).where(eq(letter.id, id)).limit(1);
      return row ?? null;
    },

    async deleteLetter(id: string) {
      await db.delete(letter).where(eq(letter.id, id));
    },
  };
}

export type TributeRepository = ReturnType<typeof createTributeRepository>;
