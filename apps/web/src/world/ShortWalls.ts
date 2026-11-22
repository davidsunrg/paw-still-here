import * as THREE from 'three';
import { CONFIG } from '../config';
import { SECTION_CELLS, SECTIONS, type Section } from '../data/pets';
import { bench } from './parts';
import { PawTrail } from './PawTrail';
import { canvasTexture, makeCanvas, plankTexture, textMesh } from './textures';
import { createGalleryContent, type Gallery, type ShellCell } from './Gallery';
import type { World } from './World';

/** 短墙模块的尺寸（米）：宽 4.8、厚 0.35、高 4.8，单面 4 列 × 4 排 = 16 幅 */
const MOD = { w: 4.8, t: 0.35, h: 4.8, base: 0.12 };
const COL_PITCH = 1.2;
const ROW_Y = [1.15, 2.15, 3.05, 3.8];
const FRAME = [0.9, 0.9, 0.65, 0.65];
const FRAME_COLORS = [0x3a3430, 0x4a3f35, 0x2b2724];

/** 每面墙下沿的列号 1–12：所有墙共用一张图 */
let columnRuler: THREE.CanvasTexture | null = null;
function columnRulerTexture() {
  if (columnRuler) return columnRuler;
  const [canvas, ctx] = makeCanvas(1200, 40);
  ctx.fillStyle = 'rgba(74,61,49,0.88)';
  ctx.font = '600 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    ctx.fillText(String(i + 1), (i + 0.5) * 100, 19);
    ctx.globalAlpha = 0.3;
    ctx.fillRect(i * 100 + 34, 34, 32, 1.5);
    ctx.globalAlpha = 1;
  }
  columnRuler = canvasTexture(canvas);
  return columnRuler;
}
let rulerMaterial: THREE.MeshBasicMaterial | null = null;
function columnRulerMaterial() {
  if (rulerMaterial) return rulerMaterial;
  rulerMaterial = new THREE.MeshBasicMaterial({
    map: columnRulerTexture(),
    transparent: true,
    depthWrite: false,
  });
  return rulerMaterial;
}

/** 墙号牌（R2LI · S，两面各一块）+ 下沿列号 1–12 */
function wallDecor(w: World, mx: number, mz: number, cols: number, code: string) {
  const { kit } = w;
  const width = cols * COL_PITCH;
  for (const face of [0, Math.PI]) {
    const nx = Math.sin(face);
    const nz = Math.cos(face);
    const d = MOD.t / 2 + 0.02;
    const px = mx + nx * d;
    const pz = mz + nz * d;
    const label = `${code} · ${face === 0 ? 'S' : 'N'}`;
    const text = textMesh(label, { height: 0.26, color: '#f7ecd8' });
    const plateW = Math.min(width - 0.6, text.userData.width + 0.34);
    kit.box(px, 4.55, pz, plateW, 0.4, 0.04, 0x302b27, face);
    text.position.set(mx + nx * (d + 0.024), 4.55, mz + nz * (d + 0.024));
    text.rotation.y = face;
    w.scene.add(text);
    if (cols === 12) {
      const ruler = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.3), columnRulerMaterial());
      ruler.position.set(mx + nx * (d + 0.004), 0.44, mz + nz * (d + 0.004));
      ruler.rotation.y = face;
      w.scene.add(ruler);
    }
  }
}
const WALL = 0xf0ebe2;
const BASE = 0x2f2b27;
const CAP = 0xe2dccf;

/** 大厅：62 × 40m，南边和 Lobby 敞开相接 */
const HALL = { w: 78, d: 40, h: 5.6 };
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

/** 一整面墙：底座、墙身、压顶，两面各 cols × 4 格；cols=12 就是 14.4m 的长墙 */
function buildWall(
  w: World,
  cells: Array<{ section: Section; cell: number }>,
  start: number,
  mx: number,
  mz: number,
  cols: number,
  code: string,
): { shell: ShellCell[]; next: number } {
  const { kit } = w;
  const width = cols * COL_PITCH;
  kit.box(mx, MOD.base / 2, mz, width, MOD.base, MOD.t + 0.06, BASE);
  kit.box(mx, MOD.base + MOD.h / 2, mz, width, MOD.h, MOD.t, WALL);
  kit.box(mx, MOD.base + MOD.h + 0.03, mz, width + 0.06, 0.06, MOD.t + 0.08, CAP);
  w.collide(mx, mz, width + 0.06, MOD.t + 0.12, true);
  wallDecor(w, mx, mz, cols, code);

  const shell: ShellCell[] = [];
  let idx = start;
  for (const face of [0, Math.PI]) {
    const rotY = face;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < 4; r++) {
        const meta = cells[idx];
        const size = FRAME[r]!;
        const y = ROW_Y[r]!;
        const lx = (c - (cols - 1) / 2) * COL_PITCH;
        const color = FRAME_COLORS[(r + c) % FRAME_COLORS.length]!;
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
  const { kit } = w;
  const cells = floorCells().slice(0, 60);
  const x = o.x - CONFIG.hall.w / 2 + CONFIG.wallT / 2 + 0.02;
  const shell: ShellCell[] = [];
  // 靠尽头放，避开墙上那行大字
  const plaque = textMesh('Lobby · C1–C15', { height: 0.18, color: '#f4e8d2', maxWidth: 3 });
  kit.box(x + 0.03, 4.58, o.z - 16.2, 3.4, 0.32, 0.04, 0x3a3430, Math.PI / 2);
  plaque.position.set(x + 0.06, 4.58, o.z - 16.2);
  plaque.rotation.y = Math.PI / 2;
  w.scene.add(plaque);
  let idx = 0;
  for (let c = 0; c < 15; c++) {
    const z = o.z - 0.9 - c * 1.15;
    for (let r = 0; r < 4; r++) {
      const meta = cells[idx++]!;
      const size = FRAME[r]!;
      const y = ROW_Y[r]!;
      const color = FRAME_COLORS[(c + r) % FRAME_COLORS.length]!;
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
  // 地上的一串爪印：走到哪亮到哪
  new PawTrail(w, o);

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
  // 没有天花板：头顶是夜空，几串灯横过大厅
  for (const lz of [-24, -36, -48]) {
    const n = 36;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = 4.5 - 0.8 * 4 * t * (1 - t);
      kit.glowBall(o.x - 37 + t * 74, y, o.z + lz + Math.sin(t * 9 + lz) * 0.06, 0.04, i % 3 ? 0xffd9a0 : 0xfff0d0, 2.6);
    }
  }

  // 尽头的夜景窗：给长厅一个焦点（贴在北墙朝厅内的一面上）
  const winW = 12, winH = 4;
  const face = z1 + CONFIG.wallT / 2 + 0.03;
  const [wcanvas, wctx] = makeCanvas(256, 128);
  const wg = wctx.createLinearGradient(0, 0, 0, 128);
  wg.addColorStop(0, '#1a2540');
  wg.addColorStop(1, '#33496e');
  wctx.fillStyle = wg;
  wctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 70; i++) {
    wctx.fillStyle = i % 5 ? 'rgba(235,240,255,0.7)' : 'rgba(255,240,210,0.9)';
    wctx.fillRect(Math.random() * 256, Math.random() * 128, i % 7 ? 1.4 : 2.2, i % 7 ? 1.4 : 2.2);
  }
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshBasicMaterial({ map: canvasTexture(wcanvas) }),
  );
  win.position.set(o.x, 2.9, face);
  scene.add(win);
  for (const dy of [-1, 1]) kit.box(o.x, 2.9 + dy * (winH / 2 + 0.07), face + 0.01, winW + 0.5, 0.14, 0.08, 0x3a3430);
  for (const dx of [-1, 1]) kit.box(o.x + dx * (winW / 2 + 0.07), 2.9, face + 0.01, 0.14, winH + 0.5, 0.08, 0x3a3430);
  for (const dx of [-3, 0, 3]) kit.box(o.x + dx, 2.9, face + 0.01, 0.08, winH, 0.04, 0x3a3430);

  // 灯：短墙之间没有每格灯，只有顶上的几盏
  for (let i = 0; i < 7; i++) w.pointLight(o.x, 3.3, z0 - 3 - i * 5.5, 20, 18, 0xffd9b0);
  for (const s of [-1, 1]) {
    for (const dx of [17, 34]) {
      for (const dz of [-6, -20, -34]) w.pointLight(o.x + s * dx, 3.3, z0 + dz, 14, 16, 0xffd9b0);
    }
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

  // 5 排，每排每侧两组、每组 3 段连成 14.4m 的短墙；所有排对齐
  for (let row = 0; row < 5; row++) {
    const z = o.z - 22 - row * ROW_PITCH;
    for (const side of [-1, 1] as const) {
      for (const g of [0, 1]) {
        const base = o.x + side * (10.6 + g * 17.9);
        const code = `R${row + 1}${side === -1 ? 'L' : 'R'}${g === 0 ? 'I' : 'O'}`;
        const r = buildWall(w, cells, idx, base, z, 12, code);
        shell.push(...r.shell);
        idx = r.next;
      }
    }
  }
  return shell;
}

/** 一层的照片墙：Lobby 左墙 A + 后方短墙大厅 B–H */
export function buildShortGallery(w: World, o: FloorOrigin, zone: 'hall' | 'upper'): Gallery {
  const a = buildLobbyA(w, o);
  const hall = buildHall(w, o, zone);
  const shell = [...a, ...hall];
  return createGalleryContent(w, shell);
}
