import * as THREE from 'three';
import { FLOOR_CAPACITY } from '@paw/shared';
import { CONFIG, ZONES } from '../config';
import { SECTION_CELLS, SECTIONS, type Section } from '../data/pets';
import { createGalleryContent, type Gallery, type ShellCell } from './Gallery';
import { wallStrip } from './parts';
import type { World } from './World';

/**
 * 照片墙：大厅正对大门的那一面墙，整面挂照片。
 * 24 列 × 4 排 = 96 格。人少的时候墙不该空着一大片、照片挤在角上，
 * 所以先挂视线高度的那一排，每一排从正中往两边挂；格号就是挂上去的先后。
 */
export const PHOTO_WALL = {
  cols: 24,
  /** 相邻两列的间距 */
  pitch: 0.95,
  /** 四排相框中心的高度，按先挂哪一排排列：视线高度、上面一排、最下面、最上面 */
  rowY: [1.85, 2.85, 0.85, 3.85],
  /** 照片的边长 */
  size: 0.7,
};
const FRAME_COLOR = 0x3a3430;

export interface FloorOrigin {
  x: number;
  z: number;
}

/** 一层的每一格在数据里的 section / cell，按 slot 顺序 */
function floorCells(): Array<{ section: Section; cell: number }> {
  const out: Array<{ section: Section; cell: number }> = [];
  SECTIONS.forEach((section, i) => {
    for (let cell = 1; cell <= SECTION_CELLS[i]!; cell++) out.push({ section, cell });
  });
  return out;
}

/** 砌上大厅的后墙，在朝厅内的一面排好 96 个格子 */
function buildWall(w: World, o: FloorOrigin): ShellCell[] {
  const { kit } = w;
  const H = CONFIG.wallH;
  const T = CONFIG.wallT;
  const P = PHOTO_WALL;
  const wallZ = o.z + ZONES.hallBack;

  // 墙身、顶上的一线暖光；挡住去路，也挡住视线
  kit.box(o.x, H / 2, wallZ, CONFIG.hall.w + T, H, T, CONFIG.colors.wall);
  w.collide(o.x, wallZ, CONFIG.hall.w + T, T, true);
  wallStrip(kit, o.x, wallZ, CONFIG.hall.w, 0);
  // 墙前的几盏灯：串灯照不到最下面一排
  for (const dx of [-9, -3, 3, 9]) w.pointLight(o.x + dx, 3.2, wallZ + 2.6, 20, 14, 0xffd9b0);

  const face = wallZ + T / 2;
  const cells = floorCells();
  const shell: ShellCell[] = [];
  // 一排里的先后：正中偏左、正中偏右、再往外一列……
  const order = Array.from({ length: P.cols }, (_, i) => P.cols / 2 - 1 + (i % 2 ? 1 : -1) * Math.ceil(i / 2));
  P.rowY.forEach((y, row) => {
    order.forEach((c, i) => {
      const no = row * P.cols + i + 1;
      const meta = cells[no - 1];
      if (!meta) return;
      // 墙朝 +Z（朝大门）：面向墙时左手是 -X
      const x = o.x + (c - (P.cols - 1) / 2) * P.pitch;
      shell.push({
        section: meta.section,
        cell: meta.cell,
        rotY: 0,
        photoAt: new THREE.Vector3(x, y, face + 0.02),
        labelAt: new THREE.Vector3(x, y - P.size / 2 - 0.11, face + 0.035),
        labelW: 0.62,
        labelH: 0.155,
        // 花和蜡烛放在这一列墙脚前的地上
        ledge: new THREE.Vector3(x, 0.04, face + 0.32),
        frame: FRAME_COLOR,
        size: P.size,
        no,
      });
    });
  });
  if (import.meta.env.DEV && shell.length !== FLOOR_CAPACITY) {
    console.warn(`[photo wall] built ${shell.length} cells, a floor holds ${FLOOR_CAPACITY}`);
  }
  return shell;
}

/** 大厅的照片墙：后墙一整面 */
export function buildPhotoWall(w: World, o: FloorOrigin): Gallery {
  return createGalleryContent(w, buildWall(w, o));
}
