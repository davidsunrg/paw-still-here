import * as THREE from 'three';
import { CONFIG } from '../config';
import { STR } from '../i18n';
import { canvasTexture, FONT, makeCanvas } from './textures';
import type { World } from './World';

/** 图板在墙上的大小（米） */
const BOARD = { w: 2.4, h: 1.92, y: 1.95 };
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
  text(STR.map.key, W / 2, 104, 22, DIM);

  // 地面：Lobby + 大厅
  ctx.fillStyle = '#3a332b';
  ctx.fillRect(X(-12), Y(-18), 24 * s, 18 * s);
  ctx.fillRect(X(-39), Y(-58), 78 * s, 40 * s);
  // 中央过道
  ctx.fillStyle = '#4a4135';
  ctx.fillRect(X(-3.4), Y(-58), 6.8 * s, 40 * s);

  // 短墙：5 排 × 4 面，每面一个字母；一排从西到东是 A B C D
  ctx.fillStyle = '#8a7f6d';
  for (let row = 0; row < 5; row++) {
    const z = -26 - row * 6;
    for (const side of [-1, 1]) {
      for (const g of [0, 1]) {
        const base = side * (10.6 + g * 17.9);
        ctx.fillRect(X(base - 7.2), Y(z) - 2, 14.4 * s, 4);
        const inRow = side === -1 ? (g === 1 ? 0 : 1) : (g === 0 ? 2 : 3);
        text(String.fromCharCode(65 + row * 4 + inRow), X(base), Y(z) - 15, 22, INK);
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

  text('Lobby', X(0), Y(-9) - 34, 24, INK);

  // 入口和你在这里
  text(STR.map.entrance, W / 2, Y(0) + 36, 24);
  const hx = X(-1.9);
  const hy = Y(-9) + 34;
  ctx.fillStyle = '#ffb45a';
  ctx.beginPath();
  ctx.arc(hx, hy, 6, 0, Math.PI * 2);
  ctx.fill();
  text(STR.map.here, hx + 12, hy, 17, '#ffb45a', 'left');

  return canvasTexture(c);
}

export interface FloorMapHandle {
  setFloor(floor: number): void;
}

/** 门厅的总览图：默认在老入口墙，也可以放到左墙靠入口的那一段 */
export function buildFloorMap(
  w: World,
  origin: { x: number; z: number } = { x: 0, z: 0 },
  place: 'entrance' | 'west' = 'entrance',
): FloorMapHandle {
  const { kit } = w;
  const material = new THREE.MeshBasicMaterial({ map: mapTexture(1) });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), material);
  if (place === 'west') {
    const face = origin.x - CONFIG.hall.w / 2 + CONFIG.wallT / 2;
    const z = origin.z - 4.0;
    kit.box(face + 0.025, BOARD.y, z, 0.05, BOARD.h + 0.12, BOARD.w + 0.12, CONFIG.colors.woodDark);
    board.position.set(face + 0.052, BOARD.y, z);
    board.rotation.y = Math.PI / 2;
    kit.glowBox(face + 0.1, BOARD.y + BOARD.h / 2 + 0.11, z, 0.03, 0.02, BOARD.w * 0.6, CONFIG.colors.warm, 2.2);
  } else {
    const x = origin.x + CONFIG.hall.mapX;
    const face = origin.z - CONFIG.wallT / 2;
    kit.box(x, BOARD.y, face - 0.025, BOARD.w + 0.12, BOARD.h + 0.12, 0.05, CONFIG.colors.woodDark);
    board.position.set(x, BOARD.y, face - 0.052);
    board.rotation.y = Math.PI;
    kit.glowBox(x, BOARD.y + BOARD.h / 2 + 0.11, face - 0.1, BOARD.w * 0.6, 0.02, 0.03, CONFIG.colors.warm, 2.2);
  }
  w.scene.add(board);
  return {
    setFloor(floor: number) {
      const old = material.map;
      material.map = mapTexture(floor);
      material.needsUpdate = true;
      old?.dispose();
    },
  };
}
