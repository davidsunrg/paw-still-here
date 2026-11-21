import * as THREE from 'three';
import { CONFIG } from '../config';
import { SECTION_CELLS, SECTIONS, type Section } from '../data/pets';
import { STR } from '../i18n';
import { bench } from './parts';
import { plankTexture, textMesh } from './textures';
import { createGalleryContent, type Gallery, type ShellCell } from './Gallery';
import type { World } from './World';

/** 短墙模块的尺寸（米）：宽 4.8、厚 0.35、高 4.8，单面 4 列 × 4 排 = 16 幅 */
const MOD = { w: 4.8, t: 0.35, h: 4.8, base: 0.12 };
const COL_X = [-1.8, -0.6, 0.6, 1.8];
const ROW_Y = [1.15, 2.15, 3.05, 3.8];
const FRAME = [0.9, 0.9, 0.65, 0.65];
const FRAME_COLORS = [0xd8d1c5, 0xcfc7ba, 0xc6bdae];
const WALL = 0xf0ebe2;
const BASE = 0x2f2b27;
const CAP = 0xe2dccf;

/** 大厅：62 × 40m，南边和 Lobby 敞开相接 */
const HALL = { w: 62, d: 40, h: 5.6 };
const GAP = 0.8;
const ROW_PITCH = 6;

export interface FloorOrigin {
  x: number;
  z: number;
}

/** 每层 2052 个格：A 60（Lobby 左墙）、B 66（入口）、C–H 各 321（短墙大厅） */
export function floorCells(): Array<{ section: Section; cell: number }> {
  const out: Array<{ section: Section; cell: number }> = [];
  SECTIONS.forEach((section, i) => {
    for (let cell = 1; cell <= SECTION_CELLS[i]!; cell++) out.push({ section, cell });
  });
  return out;
}

/** 局部坐标 (lx, d) 按 rotY 旋转到世界偏移 */
function offset(rotY: number, lx: number, d: number): [number, number] {
  const nx = Math.sin(rotY);
  const nz = Math.cos(rotY);
  const rx = Math.cos(rotY);
  const rz = -Math.sin(rotY);
  return [rx * lx + nx * d, rz * lx + nz * d];
}

/** 在一面平整的墙上画一个相框（Lobby 左墙） */
function wallSlats(w: World, x: number, z: number, y: number, size: number, color: number) {
  const { kit } = w;
  kit.box(x + 0.02, y + size / 2 + 0.025, z, 0.06, 0.05, size + 0.1, color);
  kit.box(x + 0.02, y - size / 2 - 0.025, z, 0.06, 0.05, size + 0.1, color);
  kit.box(x + 0.02, y, z - size / 2 - 0.025, 0.06, size + 0.1, 0.05, color);
  kit.box(x + 0.02, y, z + size / 2 + 0.025, 0.06, size + 0.1, 0.05, color);
}

/** 在一面短墙的任意一面上画一个相框（4 根细边框） */
function frameSlats(w: World, mx: number, mz: number, rotY: number, lx: number, y: number, size: number, color: number) {
  const { kit } = w;
  const at = (dx: number, dy: number, d: number): [number, number, number] => {
    const [ox, oz] = offset(rotY, lx + dx, d);
    return [mx + ox, y + dy, mz + oz];
  };
  const slat = (dx: number, dy: number, sx: number, sy: number) => {
    const [x, yy, z] = at(dx, dy, MOD.t / 2 + 0.03);
    kit.box(x, yy, z, sx, sy, 0.05, color, rotY);
  };
  slat(0, size / 2 + 0.025, size + 0.1, 0.05);
  slat(0, -size / 2 - 0.025, size + 0.1, 0.05);
  slat(-size / 2 - 0.025, 0, 0.05, size + 0.1);
  slat(size / 2 + 0.025, 0, 0.05, size + 0.1);
}

/** 一块短墙：底座、墙身、压顶，两面各 16 格 */
function buildModule(
  w: World,
  cells: Array<{ section: Section; cell: number }>,
  start: number,
  mx: number,
  mz: number,
): { shell: ShellCell[]; next: number } {
  const { kit } = w;
  kit.box(mx, MOD.base / 2, mz, MOD.w, MOD.base, MOD.t + 0.06, BASE);
  kit.box(mx, MOD.base + MOD.h / 2, mz, MOD.w, MOD.h, MOD.t, WALL);
  kit.box(mx, MOD.base + MOD.h + 0.03, mz, MOD.w + 0.06, 0.06, MOD.t + 0.08, CAP);
  w.collide(mx, mz, MOD.w + 0.06, MOD.t + 0.12, true);

  const shell: ShellCell[] = [];
  let idx = start;
  for (const face of [0, Math.PI]) {
    const rotY = face;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        const meta = cells[idx];
        const size = FRAME[r]!;
        const y = ROW_Y[r]!;
        const lx = COL_X[c]!;
        const color = FRAME_COLORS[(r + c) % FRAME_COLORS.length]!;
        frameSlats(w, mx, mz, rotY, lx, y, size, color);
        if (meta) {
          const [ox, oz] = offset(rotY, lx, MOD.t / 2 + 0.02);
          const [lox, loz] = offset(rotY, lx, MOD.t / 2 + 0.035);
          const [bax, baz] = offset(rotY, lx, MOD.t / 2 + 0.32);
          shell.push({
            section: meta.section,
            cell: meta.cell,
            rotY,
            photoAt: new THREE.Vector3(mx + ox, y, mz + oz),
            labelAt: new THREE.Vector3(mx + lox, y - size / 2 - 0.11, mz + loz),
            labelW: 0.62,
            labelH: 0.155,
            ledge: new THREE.Vector3(mx + bax, 0.04, mz + baz),
            frame: color,
            size,
          });
        }
        idx++;
      }
    }
  }
  return { shell, next: idx };
}

/** Lobby 左墙的 A 区：15 列 × 4 排，单面 60 格 */
function buildLobbyA(w: World, o: FloorOrigin): ShellCell[] {
  const cells = floorCells().slice(0, 60);
  const x = o.x - CONFIG.hall.w / 2 + CONFIG.wallT / 2 + 0.02;
  const shell: ShellCell[] = [];
  let idx = 0;
  for (let c = 0; c < 15; c++) {
    const z = o.z - 0.9 - c * 1.15;
    for (let r = 0; r < 4; r++) {
      const meta = cells[idx++]!;
      const size = FRAME[r]!;
      const y = ROW_Y[r]!;
      const color = FRAME_COLORS[(c + r) % FRAME_COLORS.length]!;
      wallSlats(w, x, z, y, size, color);
      shell.push({
        section: meta.section,
        cell: meta.cell,
        rotY: Math.PI / 2,
        photoAt: new THREE.Vector3(x + 0.02, y, z),
        labelAt: new THREE.Vector3(x + 0.035, y - size / 2 - 0.11, z),
        labelW: 0.62,
        labelH: 0.155,
        ledge: new THREE.Vector3(x + 0.32, 0.04, z),
        frame: color,
        size,
      });
    }
  }
  return shell;
}

/** 大厅的地面、墙、灯和长凳 */
function buildHallRoom(w: World, o: FloorOrigin, zone: 'hall' | 'upper') {
  const { kit, scene } = w;
  const T = CONFIG.wallT;
  const H = HALL.h;
  const z0 = o.z - 18;
  const z1 = z0 - HALL.d;
  const midZ = (z0 + z1) / 2;

  const planks = plankTexture();
  planks.repeat.set(HALL.w / 2.4, HALL.d / 2.4);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HALL.w, HALL.d).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: planks, roughness: 0.55, color: 0xd9c9b0 }),
  );
  floor.position.set(o.x, 0.04, midZ);
  floor.receiveShadow = true;
  scene.add(floor);
  // 中央过道稍亮一点
  kit.box(o.x, 0.045, midZ, 6.8, 0.01, HALL.d, 0xefe7da);

  // 外围墙：左右和尽头；南边只有 Lobby 两侧的两段
  for (const s of [-1, 1]) {
    kit.box(o.x + s * (HALL.w / 2), H / 2, midZ, T, H, HALL.d, WALL);
    w.collide(o.x + s * (HALL.w / 2), midZ, T, HALL.d, true);
    const seg = HALL.w / 2 - CONFIG.hall.w / 2;
    kit.box(o.x + s * (CONFIG.hall.w / 2 + seg / 2), H / 2, z0, seg, H, T, WALL);
    w.collide(o.x + s * (CONFIG.hall.w / 2 + seg / 2), z0, seg, T, true);
  }
  kit.box(o.x, H / 2, z1, HALL.w + T, H, T, WALL);
  w.collide(o.x, z1, HALL.w, T, true);

  // 顶：把大厅盖起来，和外面的树林、夜空隔开；中间三条天窗光带
  const ceiling = HALL.h - 0.1;
  // 天花板用不受点光源影响的浅色面，避免灯在顶上烧出一块
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(HALL.w, HALL.d).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xcdc5b7, side: THREE.DoubleSide }),
  );
  top.position.set(o.x, ceiling, midZ);
  scene.add(top);
  // 天花上的横梁，给长厅一点节奏
  for (let z = z0 - 6; z > z1; z -= 8) {
    kit.box(o.x, ceiling - 0.12, z, HALL.w, 0.18, 0.3, 0xbdb4a4);
  }
  // Lobby 敞开处的过梁
  kit.box(o.x, ceiling, z0, CONFIG.hall.w, 0.24, 0.5, 0xcdc5b7);

  // 尽头的夜景窗：给长厅一个焦点
  const winW = 12, winH = 4;
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshBasicMaterial({ color: 0x9fb2cf }),
  );
  win.position.set(o.x, 2.9, z1 + 0.06);
  scene.add(win);
  kit.box(o.x, 2.9, z1 + 0.04, winW + 0.5, winH + 0.5, 0.06, 0x3a3430);
  for (const dx of [-3, 0, 3]) kit.box(o.x + dx, 2.9, z1 + 0.07, 0.08, winH, 0.03, 0x3a3430);

  // 灯：短墙之间没有每格灯，只有顶上的几盏
  for (let i = 0; i < 7; i++) w.pointLight(o.x, 3.3, z0 - 3 - i * 5.5, 20, 16, 0xffd9b0);
  for (const s of [-1, 1]) {
    for (const dz of [-6, -20, -34]) w.pointLight(o.x + s * 17, 3.3, z0 + dz, 14, 14, 0xffd9b0);
  }
  // 尽头两盏，别让最里面全黑
  for (const s of [-1, 1]) w.pointLight(o.x + s * 14, 3.2, z1 + 5, 18, 16, 0xffd9b0);

  // 长凳：中央过道两侧，避开正中间
  for (const [dx, dz, rot] of [
    [-2.9, -26, Math.PI / 2],
    [2.9, -40, Math.PI / 2],
    [-2.9, -50, Math.PI / 2],
  ] as const) {
    bench(w, o.x + dx, o.z + dz, rot, 1.8, zone);
  }
}

/** 大厅里的短墙：3 块入口墙 + 6 排 × 10 块 */
function buildHall(w: World, o: FloorOrigin, zone: 'hall' | 'upper'): ShellCell[] {
  buildHallRoom(w, o, zone);
  const cells = floorCells();
  const shell: ShellCell[] = [];
  let idx = 60;

  // 入口的 3 块，正对大门
  for (const dx of [-8.2, -2.6, 7.4]) {
    const r = buildModule(w, cells, idx, o.x + dx, o.z - 19.3);
    shell.push(...r.shell);
    idx = r.next;
  }
  // 6 排，每排左右各 5 块
  for (let row = 0; row < 6; row++) {
    const z = o.z - 22 - row * ROW_PITCH;
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 5; i++) {
        const x = o.x + side * (5.8 + i * (MOD.w + GAP));
        const r = buildModule(w, cells, idx, x, z);
        shell.push(...r.shell);
        idx = r.next;
      }
    }
  }
  return shell;
}

/** 每一区第一格和最后一格上方挂一块区牌 */
function addSectionPlaques(w: World, shell: ShellCell[]) {
  const { kit } = w;
  SECTIONS.forEach((section, i) => {
    const list = shell.filter((s) => s.section === section);
    if (!list.length) return;
    const ends = [list[0]!, list[list.length - 1]!];
    ends.forEach((cell) => {
      const n = SECTION_CELLS[i]!;
      const text = textMesh(STR.sectionPlaque(section, n), { height: 0.2, color: '#f4e8d2', maxWidth: 2.4 });
      const nx = Math.sin(cell.rotY);
      const nz = Math.cos(cell.rotY);
      kit.box(cell.photoAt.x + nx * 0.03, 4.55, cell.photoAt.z + nz * 0.03, 2.5, 0.3, 0.04, 0x3a3430, cell.rotY);
      text.position.set(cell.photoAt.x + nx * 0.06, 4.55, cell.photoAt.z + nz * 0.06);
      text.rotation.y = cell.rotY;
      w.scene.add(text);
    });
  });
}

/** 一层的照片墙：Lobby 左墙 A + 后方短墙大厅 B–H */
export function buildShortGallery(w: World, o: FloorOrigin, zone: 'hall' | 'upper'): Gallery {
  const a = buildLobbyA(w, o);
  const hall = buildHall(w, o, zone);
  const shell = [...a, ...hall];
  addSectionPlaques(w, shell);
  return createGalleryContent(w, shell);
}
