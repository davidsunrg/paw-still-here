import * as THREE from 'three';
import { CONFIG } from '../config';
import { SECTION_CELLS, SECTIONS } from '../data/pets';
import { STR } from '../i18n';
import { canvasTexture, FONT, makeCanvas } from './textures';
import type { World } from './World';

/** 图板在墙上的大小（米） */
const BOARD = { w: 1.9, h: 1.52, y: 1.85 };
const INK = '#e9d3a2';
const DIM = 'rgba(233,211,162,0.5)';

/** 本层总览：方形 Lobby 在下，短墙大厅在上；换楼层时只换贴图 */
function mapTexture(floor: number) {
  const W = 1000;
  const H = 800;
  const [c, ctx] = makeCanvas(W, H);
  const s = 9;
  const X = (x: number) => 500 + x * s;
  const Y = (z: number) => 720 + z * s;

  ctx.fillStyle = '#2b2622';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, W - 28, H - 28);

  const text = (t: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'center') => {
    ctx.font = `600 ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(t, x, y);
  };

  text(STR.map.floorTitle(floor), W / 2, 52, 42);

  // 地面：Lobby + 大厅
  ctx.fillStyle = '#3a332b';
  ctx.fillRect(X(-12), Y(-18), 24 * s, 18 * s);
  ctx.fillRect(X(-39), Y(-58), 78 * s, 40 * s);
  // 中央过道
  ctx.fillStyle = '#4a4135';
  ctx.fillRect(X(-3.4), Y(-58), 6.8 * s, 40 * s);

  // 短墙：5 排，每侧两组、每组 3 段
  ctx.fillStyle = '#8a7f6d';
  for (let row = 0; row < 5; row++) {
    const z = -22 - row * 6;
    const shift = row % 2 ? 1.2 : 0;
    for (const side of [-1, 1]) {
      for (const g of [0, 1]) {
        const base = side * (10.6 + g * 17.9 + shift);
        for (const dx of [-4.8, 0, 4.8]) {
          const x = base + side * dx;
          ctx.fillRect(X(x - 2.4), Y(z) - 2, 4.8 * s, 4);
        }
      }
    }
  }
  // 外轮廓
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(X(-12), Y(-18), 24 * s, 18 * s);
  ctx.strokeRect(X(-39), Y(-58), 78 * s, 40 * s);
  // Lobby 和大厅之间敞开
  ctx.fillStyle = '#2b2622';
  ctx.fillRect(X(-12) + 3, Y(-18) - 2, 24 * s - 6, 4);

  // 分区
  ctx.fillStyle = INK;
  text(STR.sectionName('A'), X(-11.8) + 18, Y(-9), 26, INK, 'left');
  text(`${STR.map.cells(SECTION_CELLS[0]!)}`, X(-11.8) + 18, Y(-9) + 28, 18, DIM, 'left');
  text(`${STR.sectionName('B')} ${STR.map.cells(SECTION_CELLS[1]!)}`, X(0), Y(-20) + 26, 18, INK);
  SECTIONS.slice(2).forEach((section, i) => {
    const z = -22 - i * 6;
    text(`${section} ${STR.map.cells(SECTION_CELLS[2 + i]!)}`, X(0), Y(z) - 10, 16, DIM);
  });
  text(STR.map.hall, X(0), Y(-56), 20, INK);

  // 入口和你在这里
  text(STR.map.entrance, W / 2, Y(0) + 36, 24);
  const hx = X(0);
  const hy = Y(-9);
  ctx.fillStyle = '#ffb45a';
  ctx.beginPath();
  ctx.arc(hx, hy, 7, 0, Math.PI * 2);
  ctx.fill();
  text(STR.map.here, hx + 14, hy, 18, '#ffb45a', 'left');

  return canvasTexture(c);
}

export interface FloorMapHandle {
  setFloor(floor: number): void;
}

/** 电梯旁的本层总览图；换楼层时只换贴图 */
export function buildFloorMap(w: World, origin: { x: number; z: number } = { x: 0, z: 0 }): FloorMapHandle {
  const { kit } = w;
  const x = origin.x + CONFIG.hall.mapX;
  const face = origin.z - CONFIG.wallT / 2;
  kit.box(x, BOARD.y, face - 0.025, BOARD.w + 0.12, BOARD.h + 0.12, 0.05, CONFIG.colors.woodDark);
  const material = new THREE.MeshBasicMaterial({ map: mapTexture(1) });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), material);
  board.position.set(x, BOARD.y, face - 0.052);
  board.rotation.y = Math.PI;
  w.scene.add(board);
  kit.glowBox(x, BOARD.y + BOARD.h / 2 + 0.11, face - 0.1, BOARD.w * 0.6, 0.02, 0.03, CONFIG.colors.warm, 2.2);
  return {
    setFloor(floor: number) {
      const old = material.map;
      material.map = mapTexture(floor);
      material.needsUpdate = true;
      old?.dispose();
    },
  };
}
