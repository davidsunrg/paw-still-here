import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { STR } from '../i18n';
import type { Pet } from './pets';

export interface WallAddress {
  floor: number;
  /** 1–96：照片墙上第几个挂上去的位置（先挂视线高度的一排，从正中往两边） */
  no: number;
}

/** 从永久 slot 推出照片墙上的地址：每层一面墙，相框下面小铭牌上的号就是它 */
export function slotToWall(slot: number): WallAddress | null {
  if (!Number.isFinite(slot) || slot < 0 || slot >= GALLERY_CAPACITY) return null;
  return { floor: Math.floor(slot / FLOOR_CAPACITY) + 1, no: (slot % FLOOR_CAPACITY) + 1 };
}

/** 相框下面和纪念角里写的短号：#45 */
export function wallNo(pet: Pet): string {
  const a = slotToWall(pet.slot);
  return a ? `#${a.no}` : '';
}

/** 给访客看的地址：Photo wall · No. 45 */
export function wallAddress(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  return STR.grid.hall(a.floor, a.no);
}

/** 紧凑地址：F1-45（搜索、分享用） */
export function wallCode(pet: Pet): string {
  const a = slotToWall(pet.slot);
  if (!a) return '';
  return STR.grid.code(a.floor, a.no);
}
