import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { STR } from '../i18n';
import type { Pet } from './pets';

/** Lobby 左墙：15 列 × 4 排 */
const LOBBY_CELLS = 60;
/** 大厅一面墙：南北两面各 48 格 */
const PER_WALL = 96;
const WALLS = 20;
/**
 * 一排 4 面墙，从西到东是「外、内、内、外」。
 * 搭建时按「左内、左外、右内、右外」的顺序，字母要换成 A B C D。
 */
const ROW_ORDER = [1, 0, 2, 3];

export interface WallAddress {
  floor: number;
  /** 'Lb' 是 Lobby 左墙，A–T 是大厅的 20 面墙 */
  wall: string;
  /** 1–96（L 墙是 1–60）：南面 1–48，北面 49–96 */
  no: number;
}

/**
 * 从永久 slot 推出墙面地址。
 * 一面墙两面都挂照片，所以一面墙 96 格；墙上的大字母和照片角上的小号就是地址。
 */
export function slotToWall(slot: number): WallAddress | null {
  if (!Number.isFinite(slot) || slot < 0 || slot >= GALLERY_CAPACITY) return null;
  const floor = Math.floor(slot / FLOOR_CAPACITY) + 1;
  const local = slot % FLOOR_CAPACITY;
  if (local < LOBBY_CELLS) return { floor, wall: 'Lb', no: local + 1 };
  const idx = local - LOBBY_CELLS;
  const wallIndex = Math.floor(idx / PER_WALL);
  if (wallIndex >= WALLS) return null;
  const row = Math.floor(wallIndex / 4);
  const wall = String.fromCharCode(65 + row * 4 + ROW_ORDER[wallIndex % 4]!);
  return { floor, wall, no: (idx % PER_WALL) + 1 };
}

/** 给访客看的地址：Floor 3 · Wall A · No. 45 */
export function wallAddress(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  if (a.wall === 'Lb') return STR.grid.lobby(a.floor, a.no);
  return STR.grid.hall(a.floor, a.wall, a.no);
}

/** 紧凑地址：F3-A45（搜索、分享、照片角上的小号配上墙上的字母） */
export function wallCode(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  if (a.wall === 'Lb') return STR.grid.lobbyCode(a.floor, a.no);
  return STR.grid.code(a.floor, a.wall, a.no);
}
