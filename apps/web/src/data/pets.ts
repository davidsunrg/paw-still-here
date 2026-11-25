import { CONFIG } from '../config';
import { FLOOR_CAPACITY, GALLERY_CAPACITY, SECTION_CELLS as SHARED_SECTION_CELLS, SECTIONS as SHARED_SECTIONS, slotToPlacement } from '@paw/shared';
import { STR } from '../i18n';

/** 物种的代号；显示名在语言文件里 */
export type Species = 'cat' | 'dog' | 'rabbit' | 'hamster' | 'bird';

export const SECTIONS = SHARED_SECTIONS;
export type Section = (typeof SECTIONS)[number];

export interface Pet {
  id: string;
  /** 分享链接里 /p/ 后面那段；示例宠物和迁移前的老数据没有 */
  slug?: string;
  /** 全局 slot：0–2051，楼层和格子都由它推出来 */
  slot: number;
  name: string;
  species: Species;
  breed?: string;
  birthDate?: string;
  passedDate?: string;
  photoUrl?: string;
  /** 主图上传 ID，编辑时用于保留或替换 */
  mainUploadId?: string;
  photos?: string[];
  /** 有序相册的上传 ID 与公开地址 */
  photoUploads?: Array<{ uploadId: string; url: string }>;
  message?: string;
  /** 所有人给它的心意合计；星图和柜子的暖光用，不显示成等级 */
  light?: number;
  flowers: number;
  candles: number;
  floor: number;
  section: Section;
  cell: number;
  fur: string;
  bg: number;
  /** 来自 API 的真实纪念宠物 */
  isReal?: boolean;
  /** 当前匿名用户可否编辑/删除 */
  canManage?: boolean;
}

export const SECTION_CELLS = SHARED_SECTION_CELLS;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FUR: Record<Species, string[]> = {
  cat: ['#f0a04b', '#9a9aa2', '#f5f0e6', '#4a4442', '#c9a27a'],
  dog: ['#e0b070', '#f4ede0', '#8a5c3c', '#4a423e', '#d08c4a'],
  rabbit: ['#fbfbf8', '#cfc6bd', '#b08a68'],
  hamster: ['#f1c98d', '#e9e2d6', '#c9a87f'],
  bird: ['#ffd84d', '#8fd0f0', '#9be08f', '#f5f5f5'],
};

const LIFESPAN: Record<Species, [number, number]> = {
  cat: [8, 18],
  dog: [7, 16],
  rabbit: [5, 10],
  hamster: [2, 3],
  bird: [5, 12],
};

const pad = (n: number) => String(n).padStart(2, '0');

const speciesTable: Species[] = [
  'cat',
  'cat',
  'cat',
  'cat',
  'cat',
  'dog',
  'dog',
  'dog',
  'dog',
  'dog',
  'rabbit',
  'rabbit',
  'hamster',
  'bird',
];

/** 某 slot 的确定性示例宠物（API 未占用的格子） */
export function buildSamplePetAtSlot(slot: number): Pet {
  const rnd = mulberry32(20261119 + slot * 991);
  const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)]!;
  const sample = STR.sample;
  const names = [...sample.names];
  const species = pick(speciesTable);
  const year = 2016 + Math.floor(rnd() * 11);
  const month = 1 + Math.floor(rnd() * (year === 2026 ? 10 : 12));
  const day = 1 + Math.floor(rnd() * 28);
  const [lo, hi] = LIFESPAN[species];
  const age = lo + Math.floor(rnd() * (hi - lo + 1));
  const bMonth = 1 + Math.floor(rnd() * 12);
  const name = names[slot % names.length] ?? sample.fallbackName(slot + 1);
  const { section, cell, floor } = slotToPlacement(slot);
  const flowers = rnd() < 0.7 ? 1 + Math.floor(rnd() * 40) : 0;
  const candles = rnd() < 0.55 ? 1 + Math.floor(rnd() * 25) : 0;
  return {
    id: `pet-sample-${slot + 1}`,
    slot,
    name,
    species,
    breed: pick(sample.breeds[species]),
    birthDate: `${year - age}-${pad(bMonth)}-${pad(1 + Math.floor(rnd() * 28))}`,
    passedDate: `${year}-${pad(month)}-${pad(day)}`,
    message: pick(sample.messages),
    flowers,
    candles,
    light: flowers + candles,
    floor,
    section: section as Section,
    cell,
    fur: pick(FUR[species]),
    bg: Math.floor(rnd() * 6),
  };
}

/** 示例集：从第一层 0 号格开始按顺序铺；默认数量由 CONFIG.petCount 决定 */
export function buildOfflineGallery(count = CONFIG.petCount): Pet[] {
  const total = Math.min(count, FLOOR_CAPACITY);
  const pets: Pet[] = [];
  for (let i = 0; i < total; i++) pets[i] = buildSamplePetAtSlot(i);
  return pets;
}

export const PETS: Pet[] = CONFIG.samplePets ? buildOfflineGallery() : [];

export const petById = new Map<string, Pet>();
/** /p/ 后面的 slug → 宠物，用来解析分享链接 */
export const petBySlug = new Map<string, Pet>();
for (const pet of PETS) {
  if (!pet) continue;
  petById.set(pet.id, pet);
  if (pet.slug) petBySlug.set(pet.slug, pet);
}

/** 链接里的 /p/<slug>；更早的 ?pet=<id> 也还能用 */
export function findPetByLink(token: string): Pet | undefined {
  return petBySlug.get(token) ?? petById.get(token);
}

/** 换掉整套餐宠；空格子（空楼层）保持为空，不把空洞填成 undefined */
export function replacePets(next: Array<Pet | undefined>): void {
  PETS.length = 0;
  petById.clear();
  petBySlug.clear();
  for (let slot = 0; slot < next.length; slot++) {
    const pet = next[slot];
    if (!pet) continue;
    PETS[slot] = pet;
    petById.set(pet.id, pet);
    if (pet.slug) petBySlug.set(pet.slug, pet);
  }
}

/** 把某一格换成刚创建/编辑好的宠物；空格也可以填；返回原来那一格的宠物 */
export function replaceSlotPet(slot: number, pet: Pet): Pet | undefined {
  if (slot < 0 || slot >= GALLERY_CAPACITY) return undefined;
  const old = PETS[slot];
  PETS[slot] = pet;
  if (old) {
    petById.delete(old.id);
    if (old.slug) petBySlug.delete(old.slug);
  }
  petById.set(pet.id, pet);
  if (pet.slug) petBySlug.set(pet.slug, pet);
  return old;
}

export function albumOf(pet: Pet): Shot[] {
  const A = CONFIG.shrine.album;
  if (pet.photos?.length) return pet.photos.map((url, i) => ({ url, variant: 1 + (i % A.variants) }));
  if (pet.photoUrl) return [];
  const n = Number(pet.id.replace(/\D/g, '')) || 0;
  const [lo, hi] = A.sample;
  const count = Math.min(A.variants, lo + (n % (hi - lo + 1)));
  return Array.from({ length: count }, (_, i) => ({ variant: 1 + ((n + i) % A.variants) }));
}

export interface Shot {
  url?: string;
  variant: number;
}