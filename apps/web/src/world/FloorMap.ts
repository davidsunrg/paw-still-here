import * as THREE from 'three';
import { CONFIG } from '../config';
import { STR } from '../i18n';
import { canvasTexture, FONT, makeCanvas } from './textures';
import type { World } from './World';

/** 图板在墙上的大小（米） */
const BOARD = { w: 2.4, h: 1.92, y: 1.95 };
const INK = '#e9d3a2';
const DIM = 'rgba(233,211,162,0.5)';

/** 本层总览：四方的大厅，正对入口的那面墙是照片墙；换楼层时只换贴图 */
function mapTexture(floor: number) {
  const W = 1000;
  const H = 800;
  const [c, ctx] = makeCanvas(W, H);
  const s = 24;
  const X = (x: number) => 500 + x * s;
  const Y = (z: number) => 690 + z * s;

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

  const hw = CONFIG.hall.w / 2;
  const d = CONFIG.hall.d;
  // 地面和四面墙
  ctx.fillStyle = '#3a332b';
  ctx.fillRect(X(-hw), Y(-d), hw * 2 * s, d * s);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(X(-hw), Y(-d), hw * 2 * s, d * s);
  // 大门
  ctx.fillStyle = '#2b2622';
  ctx.fillRect(X(-CONFIG.hall.doorHalf), Y(0) - 3, CONFIG.hall.doorHalf * 2 * s, 6);

  // 照片墙：正对入口的那一面
  ctx.fillStyle = '#ffb45a';
  ctx.fillRect(X(-hw + 0.6), Y(-d) + 5, (hw * 2 - 1.2) * s, 8);
  text(STR.map.hall, X(0), Y(-d) + 40, 26, '#ffb45a');
  text(STR.map.cells(96), X(0), Y(-d) + 72, 20, DIM);

  // 纪念树
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(X(0), Y(-d / 2), 1.6 * s, 0, Math.PI * 2);
  ctx.stroke();
  text(STR.map.tree, X(0), Y(-d / 2), 20, DIM);
  // 右墙的两个门
  text(STR.map.cinema, X(hw) - 12, Y(CONFIG.cinema.door.z), 20, DIM, 'right');
  text(STR.map.cave, X(hw) - 12, Y(CONFIG.cave.door.z), 20, DIM, 'right');

  // 入口和你在这里（图板挂在左墙靠入口的一段）
  text(STR.map.entrance, X(0), Y(0) + 32, 24);
  const hx = X(-hw) + 16;
  const hy = Y(-4);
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
