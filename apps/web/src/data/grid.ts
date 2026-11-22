import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { STR } from '../i18n';
import type { Pet } from './pets';

/** 门厅左墙：15 列 × 4 排 */
const LOBBY_CELLS = 60;
/** 大厅一面墙：12 列 × 4 排 × 两面 */
const PER_WALL = 96;
const PER_FACE = 48;
const ROWS = 4;

export interface GridAddress {
  kind: 'lobby' | 'hall';
  floor: number;
  /** 大厅里的第几排：1–5；门厅墙是 0 */
  row: number;
  side: 'L' | 'R';
  wall: 'I' | 'O';
  face: 'S' | 'N';
  /** 列：1–12（门厅 1–15） */
  col: number;
  /** 排：1–4，从下往上 */
  line: number;
}

/**
 * 按现在这套空间推导人的地址：
 * 先门厅左墙 60 格，再大厅 20 面墙（每排左右、内/外、南/北两面）。
 * 数据库里的 slot 仍然是小人真正的身份，这里只是显示。
 */
export function slotToGrid(slot: number): GridAddress | null {
  if (slot < 0 || slot >= GALLERY_CAPACITY || !Number.isFinite(slot)) return null;
  const floor = Math.floor(slot / FLOOR_CAPACITY) + 1;
  const local = slot % FLOOR_CAPACITY;
  if (local < LOBBY_CELLS) {
    return {
      kind: 'lobby',
      floor,
      row: 0,
      side: 'L',
      wall: 'I',
      face: 'S',
      col: Math.floor(local / ROWS) + 1,
      line: (local % ROWS) + 1,
    };
  }
  const idx = local - LOBBY_CELLS;
  const wallIndex = Math.floor(idx / PER_WALL);
  if (wallIndex >= 20) return null;
  const within = idx % PER_WALL;
  const cell = within % PER_FACE;
  const row = Math.floor(wallIndex / 4) + 1;
  const side = wallIndex % 4 < 2 ? 'L' : 'R';
  const wall = wallIndex % 2 === 0 ? 'I' : 'O';
  return {
    kind: 'hall',
    floor,
    row,
    side,
    wall,
    face: within < PER_FACE ? 'S' : 'N',
    col: Math.floor(cell / ROWS) + 1,
    line: (cell % ROWS) + 1,
  };
}

/** 给访客看的地址：Floor 3 · Row 2 left inner wall · south face · C4R2 */
export function gridAddress(pet: Pet): string {
  const g = slotToGrid(pet.slot);
  if (!g) return '';
  if (g.kind === 'lobby') return STR.grid.lobby(g.floor, g.col, g.line);
  return STR.grid.hall(g.floor, g.row, g.side, g.wall, g.face, g.col, g.line);
}

/** 紧凑地址：F3-R2LI-S-C4R2（搜索、分享、墙面小字） */
export function gridCode(pet: Pet): string {
  const g = slotToGrid(pet.slot);
  if (!g) return '';
  if (g.kind === 'lobby') return STR.grid.lobbyCode(g.floor, g.col, g.line);
  return STR.grid.code(g.floor, g.row, g.side, g.wall, g.face, g.col, g.line);
}
