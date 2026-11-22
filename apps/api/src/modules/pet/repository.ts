import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { gesture, letter, pet, petPhoto, petSlug, upload } from '../../db/schema';
import type { PetPhotoJoined, PetRow } from './mapper';

type PhotoInsert = Array<{ id: string; uploadId: string; role: string; position: number }>;
type BatchStatement = Parameters<Db['batch']>[0][number];

function photoValues(petId: string, rows: PhotoInsert) {
  return rows.map((row) => ({
    id: row.id,
    petId,
    uploadId: row.uploadId,
    role: row.role,
    position: row.position,
  }));
}

export function createPetRepository(db: Db) {
  /** 发过的 slug 都记一笔；已存在的（同一只宠物重名重试）就跳过 */
  const rememberSlug = (slug: string, petId: string) =>
    db.insert(petSlug).values({ slug, petId }).onConflictDoNothing();

  const run = async (statements: BatchStatement[]) => {
    const [first, ...rest] = statements;
    if (!first) return;
    await db.batch([first, ...rest] as [BatchStatement, ...BatchStatement[]]);
  };

  return {
    async listSlots(): Promise<number[]> {
      const rows = await db.select({ slot: pet.slot }).from(pet);
      return rows.map((row) => row.slot);
    },

    /** 发过的所有 slug：生成新名字时要避开它们 */
    async listSlugs(): Promise<string[]> {
      const rows = await db.select({ slug: petSlug.slug }).from(petSlug);
      return rows.map((row) => row.slug);
    },

    /** 这只宠物用过的所有名字：改回旧名时可以直接拿回来 */
    async slugsOf(petId: string): Promise<string[]> {
      const rows = await db.select({ slug: petSlug.slug }).from(petSlug).where(eq(petSlug.petId, petId));
      return rows.map((row) => row.slug);
    },

    /** 旧 slug 现在属于哪只宠物；删掉之后是 null */
    async slugOwner(slug: string): Promise<string | null> {
      const [row] = await db.select({ petId: petSlug.petId }).from(petSlug).where(eq(petSlug.slug, slug)).limit(1);
      return row?.petId ?? null;
    },

    /** 宠物、首批照片、slug 记录必须一起成功或一起回滚 */
    async insertWithPhotos(
      row: Omit<PetRow, 'createdAt' | 'updatedAt' | 'slug'> & { slug: string; createdAt: Date; updatedAt: Date },
      photos: PhotoInsert,
    ) {
      const values = {
        id: row.id,
        ownerId: row.ownerId,
        slot: row.slot,
        slug: row.slug,
        name: row.name,
        species: row.species,
        breed: row.breed,
        birthDate: row.birthDate,
        passedDate: row.passedDate,
        message: row.message,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
      const statements: BatchStatement[] = [db.insert(pet).values(values), rememberSlug(row.slug, row.id)];
      if (photos.length) statements.push(db.insert(petPhoto).values(photoValues(row.id, photos)));
      await run(statements);
    },

    /** 资料更新与相册替换同样保持原子；photos 为 undefined 时只改文字 */
    async updateWithPhotos(
      id: string,
      patch: Partial<Pick<PetRow, 'name' | 'species' | 'breed' | 'birthDate' | 'passedDate' | 'message' | 'slug' | 'updatedAt'>>,
      photos?: PhotoInsert,
      newSlug?: string,
    ) {
      const statements: BatchStatement[] = [db.update(pet).set(patch).where(eq(pet.id, id))];
      if (newSlug) statements.push(rememberSlug(newSlug, id));
      if (photos === undefined) {
        await run(statements);
        return;
      }
      statements.push(db.delete(petPhoto).where(eq(petPhoto.petId, id)));
      if (photos.length) statements.push(db.insert(petPhoto).values(photoValues(id, photos)));
      await run(statements);
    },

    /** 迁移后老宠物没有 slug：读到的时候一次性补上并写回 */
    async setSlugs(rows: Array<{ id: string; slug: string }>) {
      for (let i = 0; i < rows.length; i += 40) {
        const statements: BatchStatement[] = [];
        for (const row of rows.slice(i, i + 40)) {
          statements.push(db.update(pet).set({ slug: row.slug }).where(eq(pet.id, row.id)));
          statements.push(rememberSlug(row.slug, row.id));
        }
        await run(statements);
      }
    },

    async delete(id: string) {
      // pet_slug 的外键是 ON DELETE SET NULL：名字继续被占着，不会被新宠物捡走
      await db.batch([
        db.delete(gesture).where(eq(gesture.petId, id)),
        db.delete(letter).where(eq(letter.petId, id)),
        db.delete(petPhoto).where(eq(petPhoto.petId, id)),
        db.delete(pet).where(eq(pet.id, id)),
      ]);
    },

    async getById(id: string): Promise<PetRow | null> {
      const [row] = await db.select().from(pet).where(eq(pet.id, id)).limit(1);
      return row ?? null;
    },

    async listAllWithPhotos(): Promise<Array<{ pet: PetRow; photos: PetPhotoJoined[] }>> {
      const pets = await db.select().from(pet).orderBy(asc(pet.slot));
      if (pets.length === 0) return [];
      const ids = pets.map((p) => p.id);
      const photos = await db
        .select({
          id: petPhoto.id,
          uploadId: petPhoto.uploadId,
          petId: petPhoto.petId,
          publicUrl: upload.publicUrl,
          role: petPhoto.role,
          position: petPhoto.position,
        })
        .from(petPhoto)
        .innerJoin(upload, eq(petPhoto.uploadId, upload.id))
        .where(inArray(petPhoto.petId, ids));

      const byPet = new Map<string, PetPhotoJoined[]>();
      for (const p of photos) {
        const list = byPet.get(p.petId) ?? [];
        list.push({ id: p.id, uploadId: p.uploadId, publicUrl: p.publicUrl, role: p.role, position: p.position });
        byPet.set(p.petId, list);
      }
      return pets.map((row) => ({ pet: row, photos: byPet.get(row.id) ?? [] }));
    },

    async countMainPhoto(petId: string): Promise<number> {
      const [row] = await db
        .select({ c: sql<number>`count(*)` })
        .from(petPhoto)
        .where(and(eq(petPhoto.petId, petId), eq(petPhoto.role, 'main')));
      return Number(row?.c ?? 0);
    },
  };
}

export type PetRepository = ReturnType<typeof createPetRepository>;
