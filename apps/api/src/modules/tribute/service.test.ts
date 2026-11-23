import { describe, expect, it, vi } from 'vitest';
import type { TributeCounts, TributeKind } from '@paw/shared';
import type { PetRepository } from '../pet/repository';
import { emptyCounts, type LetterRow, type ReplyRow, type RitualRow, type TributeRepository, type TributeRow } from './repository';
import { createTributeService } from './service';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 21, 10, 0, 0);

/** 内存里的假仓库，行为照着真表：同一天同一种只能有一件 */
function setup() {
  const tributes: TributeRow[] = [];
  const rituals: RitualRow[] = [];
  const letters: LetterRow[] = [];
  /** key 是 user:letter */
  const hearts = new Map<string, number>();
  const replies: ReplyRow[] = [];
  const hidden = new Set<string>();
  const clock = { at: T0, roll: 0 };

  const repo = {
    async countsByPet() {
      return new Map<string, TributeCounts>();
    },
    async lightByPet() {
      return new Map<string, number>();
    },
    async countsForPet(petId: string, since?: Date, exceptUserId?: string) {
      const keep = (row: { petId: string; userId: string; createdAt: Date }) =>
        row.petId === petId && (!since || row.createdAt > since) && (!exceptUserId || row.userId !== exceptUserId);
      const counts = emptyCounts();
      for (const row of tributes.filter(keep)) counts[row.kind as TributeKind]++;
      counts.letter = letters.filter(keep).length;
      return counts;
    },
    async recentVariants(petId: string, kind: TributeKind, limit: number) {
      return tributes
        .filter((row) => row.petId === petId && row.kind === kind)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map((row) => row.variant);
    },
    async recentLetters(petId: string, limit: number) {
      return letters
        .filter((row) => row.petId === petId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },
    async insertTribute(row: TributeRow) {
      const clash = tributes.some((t) => t.petId === row.petId && t.userId === row.userId && t.kind === row.kind && t.day === row.day);
      // 和真的一样：drizzle 包了一层，冲突的原话在 cause 里
      if (clash) {
        throw new Error('Failed query: insert into "gesture"', {
          cause: new Error('D1_ERROR: UNIQUE constraint failed: gesture.user_id, gesture.pet_id, gesture.kind, gesture.day: SQLITE_CONSTRAINT'),
        });
      }
      tributes.push(row);
    },
    async insertRitual(row: RitualRow) {
      rituals.push(row);
    },
    async countUserRituals(userId: string, kind: string, day: string) {
      return rituals.filter((row) => row.userId === userId && row.kind === kind && row.day === day).length;
    },
    async countRitualsOnDay(kind: string, day: string) {
      return rituals.filter((row) => row.kind === kind && row.day === day).length;
    },
    async countRitualsSince(kind: string, fromDay: string) {
      return rituals.filter((row) => row.kind === kind && row.day >= fromDay).length;
    },
    sparkDays: vi.fn(async (_userId: string) => [] as Array<{ day: string; kind: string; c: number }>),
    async heartsFor(letterIds: string[], viewerId?: string | null) {
      const out = new Map<string, { count: number; hearted: boolean }>();
      for (const id of letterIds) out.set(id, { count: 0, hearted: false });
      for (const [key, at] of hearts) {
        const [userId, letterId] = key.split(':');
        void at;
        const hit = out.get(letterId!);
        if (!hit) continue;
        hit.count++;
        if (userId === viewerId) hit.hearted = true;
      }
      return out;
    },
    async repliesFor(letterIds: string[]) {
      const out = new Map<string, ReplyRow[]>();
      for (const row of replies.filter((r) => letterIds.includes(r.letterId))) {
        const list = out.get(row.letterId) ?? [];
        list.push(row);
        out.set(row.letterId, list);
      }
      return out;
    },
    async hiddenFor(letterIds: string[], viewerId?: string | null) {
      return new Set(letterIds.filter((id) => hidden.has(`${viewerId}:${id}`)));
    },
    async addHeart(userId: string, letterId: string, at: Date) {
      hearts.set(`${userId}:${letterId}`, at.getTime());
    },
    async removeHeart(userId: string, letterId: string) {
      hearts.delete(`${userId}:${letterId}`);
    },
    async heartCount(letterId: string) {
      return [...hearts.keys()].filter((key) => key.endsWith(`:${letterId}`)).length;
    },
    async countHeartsSince(userId: string, since: Date) {
      return [...hearts].filter(([key, at]) => key.startsWith(`${userId}:`) && at >= since.getTime()).length;
    },
    async insertReply(row: ReplyRow) {
      replies.push(row);
    },
    async countRepliesSince(userId: string, since: Date) {
      return replies.filter((row) => row.userId === userId && row.createdAt >= since).length;
    },
    async hideLetter(userId: string, letterId: string) {
      hidden.add(`${userId}:${letterId}`);
    },
    async countLettersSince(petId: string, userId: string, since: Date) {
      return letters.filter((row) => row.petId === petId && row.userId === userId && row.createdAt >= since).length;
    },
    async insertLetter(row: LetterRow) {
      letters.push(row);
    },
    async getLetter(id: string) {
      return letters.find((row) => row.id === id) ?? null;
    },
    async deleteLetter(id: string) {
      const index = letters.findIndex((row) => row.id === id);
      if (index >= 0) letters.splice(index, 1);
    },
  } satisfies TributeRepository;

  const pets = {
    async getById(id: string) {
      return id === 'pet-1' || id === 'pet-2' ? { id, ownerId: 'owner' } : null;
    },
  } as unknown as Pick<PetRepository, 'getById'>;

  const service = createTributeService(repo, pets, { now: () => clock.at, random: () => clock.roll });
  return { service, clock, repo, tributes, rituals, letters };
}

describe('leaving gifts', () => {
  it('stores a gift with a server-chosen variant inside the range for its kind', async () => {
    const { service, clock, tributes } = setup();
    clock.roll = 0.99;
    expect(await service.give('visitor', 'pet-1', 'flower')).toEqual({ kind: 'flower', variant: 4 });
    expect(await service.give('visitor', 'pet-1', 'toy')).toEqual({ kind: 'toy', variant: 1 });
    expect(tributes.map((row) => row.day)).toEqual(['2026-11-21', '2026-11-21']);
  });

  it('allows one of each kind per visitor per pet per UTC day', async () => {
    const { service, clock } = setup();
    await service.give('visitor', 'pet-1', 'flower');
    await expect(service.give('visitor', 'pet-1', 'flower')).rejects.toMatchObject({ code: 'already_today', status: 409 });
    // 别的种类、别的宠物、别的人都不受影响
    await service.give('visitor', 'pet-1', 'candle');
    await service.give('visitor', 'pet-2', 'flower');
    await service.give('someone-else', 'pet-1', 'flower');
    // 过了 UTC 零点又可以了
    clock.at = Date.UTC(2026, 10, 22, 0, 0, 1);
    await service.give('visitor', 'pet-1', 'flower');
    expect((await service.summary('pet-1')).counts.flower).toBe(3);
  });

  it('refuses a pet that does not exist', async () => {
    const { service } = setup();
    await expect(service.give('visitor', 'nope', 'flower')).rejects.toMatchObject({ code: 'pet_not_found', status: 404 });
    await expect(service.summary('nope')).rejects.toMatchObject({ status: 404 });
  });
});

describe('rituals', () => {
  it('records a river lantern, allows three a day and then refuses', async () => {
    const { service, rituals } = setup();
    expect((await service.rite('a', 'river')).kind).toBe('river');
    await service.rite('a', 'river');
    await service.rite('a', 'river');
    await expect(service.rite('a', 'river')).rejects.toMatchObject({ code: 'rite_limit', status: 409 });
    expect(rituals).toHaveLength(3);
    // 别的访客不受影响
    await service.rite('b', 'river');
  });

  it('only burns a letter for a real pet, once a day', async () => {
    const { service } = setup();
    await expect(service.rite('a', 'fire')).rejects.toMatchObject({ code: 'pet_required' });
    await service.rite('a', 'fire', 'pet-1');
    await expect(service.rite('a', 'fire', 'pet-1')).rejects.toMatchObject({ code: 'rite_limit' });
  });

  it('reports today\'s lamps and what this visitor has left', async () => {
    const { service, clock } = setup();
    clock.at = Date.UTC(2026, 10, 21, 10);
    await service.rite('a', 'river');
    await service.rite('b', 'river');
    await service.rite('a', 'sky');
    const hall = await service.hall('a');
    expect(hall.today.river).toBe(2);
    expect(hall.today.sky).toBe(1);
    expect(hall.week.river).toBe(2);
    expect(hall.mine).toEqual({ river: 1, sky: 1 });
    expect(hall.limits).toEqual({ river: 3, sky: 2, fire: 1 });
    clock.at += DAY;
    expect((await service.hall('a')).mine).toEqual({ river: 0, sky: 0 });
  });
});

describe('summary', () => {
  it('returns totals, gift variants oldest first and letters newest first', async () => {
    const { service, clock } = setup();
    clock.roll = 0;
    await service.give('a', 'pet-1', 'flower');
    clock.at += 1000;
    clock.roll = 0.5;
    await service.give('b', 'pet-1', 'flower');
    await service.writeLetter('a', 'pet-1', 'first');
    clock.at += 1000;
    await service.writeLetter('b', 'pet-1', 'second');

    const summary = await service.summary('pet-1', 'a');
    expect(summary.counts).toEqual({ flower: 2, candle: 0, snack: 0, toy: 0, letter: 2 });
    expect(summary.gifts.flower).toEqual([0, 2]);
    expect(summary.letters.map((letter) => [letter.text, letter.mine])).toEqual([['second', false], ['first', true]]);
    expect(summary.fresh).toBeNull();
  });

  it('counts what others left since the owner last looked, not the owner\'s own', async () => {
    const { service, clock } = setup();
    await service.give('friend', 'pet-1', 'flower');
    const lastSeen = clock.at;
    clock.at += DAY;
    await service.give('friend', 'pet-1', 'flower');
    await service.give('owner', 'pet-1', 'candle');
    await service.writeLetter('friend', 'pet-1', 'thinking of you');
    await service.writeLetter('owner', 'pet-1', 'miss you');

    const summary = await service.summary('pet-1', 'owner', lastSeen);
    expect(summary.fresh).toEqual({ flower: 1, candle: 0, snack: 0, toy: 0, letter: 1 });
  });
});

describe('sparks', () => {
  it('weights each kind, caps a day at 20 and counts milestones', async () => {
    const { repo, service, clock } = setup();
    repo.sparkDays = vi.fn(async () => [
      { day: '2026-11-21', kind: 'candle', c: 2 },
      { day: '2026-11-21', kind: 'letter', c: 1 },
      { day: '2026-11-22', kind: 'river', c: 3 },
      { day: '2026-11-22', kind: 'heart', c: 20 },
    ]);
    clock.at = Date.UTC(2026, 10, 22, 10);
    await expect(service.sparks('a')).resolves.toEqual({
      lifetime: 25,
      today: 20,
      cap: 20,
      tier: 1,
      next: 30,
      milestones: [10, 30, 60, 100, 200],
    });
  });

  it('starts at zero and points at the first milestone', async () => {
    const { service } = setup();
    await expect(service.sparks('new')).resolves.toMatchObject({ lifetime: 0, today: 0, tier: 0, next: 10 });
  });
});

describe('hearts, replies and reports', () => {
  it('keeps one heart per visitor per letter and shows the viewer\'s own', async () => {
    const { service } = setup();
    const letter = await service.writeLetter('author', 'pet-1', 'hi');
    await service.heart('a', letter.id, true);
    await service.heart('a', letter.id, true);
    await expect(service.heart('b', letter.id, true)).resolves.toEqual({ hearts: 2, hearted: true });
    await expect(service.heart('b', letter.id, false)).resolves.toEqual({ hearts: 1, hearted: false });
    const [card] = (await service.summary('pet-1', 'a')).letters;
    expect(card).toMatchObject({ hearts: 1, hearted: true });
  });

  it('caps hearts and replies per day', async () => {
    const { service } = setup();
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) ids.push((await service.writeLetter(`author-${i}`, 'pet-1', `letter ${i}`)).id);
    for (let i = 0; i < 10; i++) await service.heart('a', ids[i]!, true);
    await expect(service.heart('a', ids[10]!, true)).rejects.toMatchObject({ code: 'heart_limit', status: 409 });

    await service.reply('a', ids[0]!, 'one');
    await service.reply('a', ids[0]!, 'two');
    await service.reply('a', ids[0]!, 'three');
    await expect(service.reply('a', ids[0]!, 'four')).rejects.toMatchObject({ code: 'reply_limit' });
  });

  it('hides a reported letter only for the visitor who reported it', async () => {
    const { service } = setup();
    const letter = await service.writeLetter('author', 'pet-1', 'reported');
    await service.report('a', letter.id);
    expect((await service.summary('pet-1', 'a')).letters).toHaveLength(0);
    expect((await service.summary('pet-1', 'b')).letters).toHaveLength(1);
  });

  it('returns replies oldest first with the viewer\'s own marked', async () => {
    const { service, clock } = setup();
    const letter = await service.writeLetter('author', 'pet-1', 'hi');
    await service.reply('a', letter.id, 'first');
    clock.at += 1000;
    await service.reply('b', letter.id, 'second');
    const [card] = (await service.summary('pet-1', 'b')).letters;
    expect(card?.replies.map((reply) => [reply.text, reply.mine])).toEqual([['first', false], ['second', true]]);
  });
});

describe('letters', () => {
  it('limits how many letters one visitor can leave for a pet in a day', async () => {
    const { service, clock } = setup();
    for (let i = 0; i < 5; i++) await service.writeLetter('visitor', 'pet-1', `letter ${i}`);
    await expect(service.writeLetter('visitor', 'pet-1', 'one more')).rejects.toMatchObject({ code: 'letter_limit', status: 409 });
    await service.writeLetter('visitor', 'pet-2', 'another pet is fine');
    clock.at += DAY;
    await service.writeLetter('visitor', 'pet-1', 'a new day');
  });

  it('lets the author or the pet owner remove a letter, and nobody else', async () => {
    const { service, letters } = setup();
    const mine = await service.writeLetter('visitor', 'pet-1', 'mine');
    const other = await service.writeLetter('visitor', 'pet-1', 'other');
    await expect(service.removeLetter('stranger', 'pet-1', mine.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.removeLetter('visitor', 'pet-2', mine.id)).rejects.toMatchObject({ status: 404 });
    await service.removeLetter('visitor', 'pet-1', mine.id);
    await service.removeLetter('owner', 'pet-1', other.id);
    expect(letters).toEqual([]);
  });
});
