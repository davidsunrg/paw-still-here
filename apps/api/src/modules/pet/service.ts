import type { CreatePetInput, PetDto, TributeCounts, UpdatePetInput } from '@paw/shared';
import { freeSlug, GALLERY_CAPACITY, petSlug } from '@paw/shared';
import { err, errorChainMatches } from '../../lib/errors';
import type { UploadRepository } from '../upload/repository';
import type { PetRepository } from './repository';
import { toPetDto } from './mapper';

function findFreeSlot(used: number[]): number | null {
  const set = new Set(used);
  for (let i = 0; i < GALLERY_CAPACITY; i++) {
    if (!set.has(i)) return i;
  }
  return null;
}

/** 照片墙上要带的礼物数量和灯火从哪儿来；不给就都是 0 */
export type TributeCountsSource = {
  countsByPet(): Promise<Map<string, TributeCounts>>;
  lightByPet(): Promise<Map<string, number>>;
};

export function createPetService(
  petRepo: PetRepository,
  uploadRepo: UploadRepository,
  tributes?: TributeCountsSource,
) {
  const loadCounts = () => (tributes ? tributes.countsByPet() : Promise.resolve(new Map<string, TributeCounts>()));
  const loadLights = () => (tributes ? tributes.lightByPet() : Promise.resolve(new Map<string, number>()));

  type LoadedRow = Awaited<ReturnType<PetRepository['listAllWithPhotos']>>[number];

  /**
   * 迁移前创建的宠物没有 slug：第一次读到的时候按名字补上并写回。
   * 同一只宠物并发补名时最后写入的生效，概率很低，而且只发生一次。
   */
  async function ensureSlugs(rows: LoadedRow[]) {
    const missing = rows.filter((row) => !row.pet.slug);
    if (!missing.length) return;
    const taken = new Set(await petRepo.listSlugs());
    const updates: Array<{ id: string; slug: string }> = [];
    for (const row of missing) {
      const slug = freeSlug(petSlug(row.pet.name), taken);
      taken.add(slug);
      row.pet.slug = slug;
      updates.push({ id: row.pet.id, slug });
    }
    await petRepo.setSlugs(updates);
  }

  /** 改名字时换一个 slug；改回自己用过的名字可以直接拿回来，算出来没变就返回 null */
  async function nextSlug(id: string, current: string | null, name: string): Promise<string | null> {
    const base = petSlug(name);
    if (base === current) return null;
    const taken = new Set(await petRepo.listSlugs());
    for (const own of await petRepo.slugsOf(id)) taken.delete(own);
    const slug = freeSlug(base, taken);
    return slug === current ? null : slug;
  }

  return {
    findFreeSlot(used: number[]) {
      return findFreeSlot(used);
    },

    async list(viewerUserId?: string | null): Promise<PetDto[]> {
      const [rows, counts, lights] = await Promise.all([petRepo.listAllWithPhotos(), loadCounts(), loadLights()]);
      await ensureSlugs(rows);
      return rows.map(({ pet: row, photos }) => toPetDto(row, photos, viewerUserId, counts.get(row.id), lights.get(row.id)));
    },

    /** idOrSlug 既可以是 UUID，也可以是 /p/ 后面那段；改过名的旧链接也认 */
    async get(idOrSlug: string, viewerUserId?: string | null): Promise<PetDto> {
      const [rows, counts, lights] = await Promise.all([petRepo.listAllWithPhotos(), loadCounts(), loadLights()]);
      let hit = rows.find((row) => row.pet.id === idOrSlug) ?? rows.find((row) => row.pet.slug === idOrSlug);
      if (!hit) {
        const ownerId = await petRepo.slugOwner(idOrSlug);
        if (ownerId) hit = rows.find((row) => row.pet.id === ownerId);
      }
      if (!hit) throw err.notFound('pet_not_found');
      await ensureSlugs(rows);
      return toPetDto(hit.pet, hit.photos, viewerUserId, counts.get(hit.pet.id), lights.get(hit.pet.id));
    },

    async create(ownerId: string, input: CreatePetInput): Promise<PetDto> {
      const uploadIds = [
        ...(input.mainUploadId ? [input.mainUploadId] : []),
        ...(input.galleryUploadIds ?? []),
      ];
      await assertCompletedUploads(ownerId, uploadIds, uploadRepo);
      const base = petSlug(input.name);

      // 唯一索引负责最后一道并发保护；冲突时重新找最小空位，而不是误报墙满
      for (let attempt = 0; attempt < GALLERY_CAPACITY; attempt++) {
        const [used, taken] = await Promise.all([petRepo.listSlots(), petRepo.listSlugs()]);
        const slot = findFreeSlot(used);
        if (slot === null) throw err.galleryFull();
        const id = crypto.randomUUID();
        const slug = freeSlug(base, new Set(taken));
        const now = new Date();
        const photoRows = buildPhotoRows(id, input.mainUploadId, input.galleryUploadIds ?? []);
        try {
          await petRepo.insertWithPhotos({
            id,
            ownerId,
            slot,
            slug,
            name: input.name,
            species: input.species,
            breed: input.breed ?? null,
            birthDate: input.birthDate ?? null,
            passedDate: input.passedDate ?? '',
            message: input.message ?? '',
            createdAt: now,
            updatedAt: now,
          }, photoRows);
          return await this.get(id, ownerId);
        } catch (error) {
          if (isSlotUniqueViolation(error) || isSlugUniqueViolation(error)) continue;
          throw error;
        }
      }
      throw err.galleryFull();
    },

    async update(ownerId: string, id: string, input: UpdatePetInput): Promise<PetDto> {
      const row = await petRepo.getById(id);
      if (!row) throw err.notFound('pet_not_found');
      if (row.ownerId !== ownerId) throw err.forbidden();

      const uploadIds = [
        ...(input.mainUploadId ? [input.mainUploadId] : []),
        ...(input.galleryUploadIds ?? []),
      ];
      if (uploadIds.length) await assertCompletedUploads(ownerId, uploadIds, uploadRepo);

      const freshSlug = input.name !== undefined && input.name !== row.name
        ? await nextSlug(id, row.slug, input.name)
        : null;
      const now = new Date();
      const patch = {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(freshSlug ? { slug: freshSlug } : {}),
        ...(input.species !== undefined ? { species: input.species } : {}),
        ...(input.breed !== undefined ? { breed: input.breed ?? null } : {}),
        ...(input.birthDate !== undefined ? { birthDate: input.birthDate ?? null } : {}),
        ...(input.passedDate !== undefined ? { passedDate: input.passedDate ?? null } : {}),
        ...(input.message !== undefined ? { message: input.message } : {}),
        updatedAt: now,
      };
      const replacePhotos = input.mainUploadId !== undefined || input.galleryUploadIds !== undefined;
      const photoRows = replacePhotos ? buildPhotoRows(id, input.mainUploadId, input.galleryUploadIds ?? []) : undefined;
      if (photoRows && freshSlug) await petRepo.updateWithPhotos(id, patch, photoRows, freshSlug);
      else if (photoRows) await petRepo.updateWithPhotos(id, patch, photoRows);
      else if (freshSlug) await petRepo.updateWithPhotos(id, patch, undefined, freshSlug);
      else await petRepo.updateWithPhotos(id, patch);

      return this.get(id, ownerId);
    },

    async remove(ownerId: string, id: string): Promise<void> {
      const row = await petRepo.getById(id);
      if (!row) throw err.notFound('pet_not_found');
      if (row.ownerId !== ownerId) throw err.forbidden();
      await petRepo.delete(id);
    },
  };
}

export type PetService = ReturnType<typeof createPetService>;

async function assertCompletedUploads(
  ownerId: string,
  ids: string[],
  uploadRepo: UploadRepository,
) {
  const unique = [...new Set(ids)];
  for (const uploadId of unique) {
    const row = await uploadRepo.getById(uploadId);
    if (!row) throw err.badRequest('upload_not_found');
    if (row.ownerId !== ownerId) throw err.forbidden();
    if (row.status !== 'completed') throw err.badRequest('upload_not_completed');
  }
}

function buildPhotoRows(petId: string, mainUploadId: string | undefined, galleryIds: string[]) {
  const rows: Array<{ id: string; uploadId: string; role: string; position: number }> = [];
  let pos = 0;
  if (mainUploadId) {
    rows.push({ id: crypto.randomUUID(), uploadId: mainUploadId, role: 'main', position: pos++ });
  }
  for (const uploadId of new Set(galleryIds)) {
    if (uploadId === mainUploadId) continue;
    rows.push({ id: crypto.randomUUID(), uploadId, role: 'gallery', position: pos++ });
  }
  return rows;
}

function isSlotUniqueViolation(error: unknown) {
  return errorChainMatches(error, /pet_slot_unique|UNIQUE constraint failed: pet\.slot/i);
}

function isSlugUniqueViolation(error: unknown) {
  return errorChainMatches(error, /pet_slug_unique|pet_slug\.slug|UNIQUE constraint failed: pet\.slug/i);
}
