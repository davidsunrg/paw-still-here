import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { STR } from '../i18n';
import type { Pet } from './pets';

/** 大厅一面墙：南北两面各 48 格 */
const PER_WALL = 96;
const WALLS = 20;

export interface WallAddress {
  floor: number;
  /** A–T：大厅的 20 面墙，从入口往里、每排从西到东 */
  wall: string;
  /** 1–96：南面 1–48，北面 49–96 */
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
  const wallIndex = Math.floor(local / PER_WALL);
  if (wallIndex >= WALLS) return null;
  return { floor, wall: String.fromCharCode(65 + wallIndex), no: (local % PER_WALL) + 1 };
}

/** 给访客看的地址：Floor 3 · Wall A · No. 45 */
export function wallAddress(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  return STR.grid.hall(a.floor, a.wall, a.no);
}

/** 紧凑地址：F3-A45（搜索、分享、照片角上的小号配上墙上的字母） */
export function wallCode(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  return STR.grid.code(a.floor, a.wall, a.no);
}
