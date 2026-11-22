import * as THREE from 'three';
import { CONFIG } from '../config';
import { STR } from '../i18n';
import { wallNotes } from '../data/wall-notes';
import { plant } from './parts';
import { canvasTexture, makeCanvas, textMesh } from './textures';
import type { World } from './World';

export interface LobbyWallHandle {
  /** 有人贴了新便签：重画留言墙的贴图 */
  refreshNotes(): void;
}

const PAPER = ['#f7e6a8', '#f6d3bd', '#dbe7c9', '#cfe0ea', '#eed4df', '#f7efd8'];
const INK = '#3a2a1c';

/** 固定的伪随机，保证每次重画时便签的位置、角度一样 */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawBoard(ctx: CanvasRenderingContext2D): void {
  const W = 1200;
  const H = 600;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#d3bd9b');
  g.addColorStop(1, '#c0a683');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 亚麻布的细纹
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = '#5b432c';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 9) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // 四周压暗一点
  const v = ctx.createRadialGradient(W / 2, H / 2, 90, W / 2, H / 2, 620);
  v.addColorStop(0, 'rgba(40,25,12,0)');
  v.addColorStop(1, 'rgba(40,25,12,0.28)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#6b4a2e';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  // 便签的网格和缩略图都按 1200×600 画

  const rand = seeded(37);
  const order = Array.from({ length: 70 }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const r = Math.floor(rand() * (i + 1));
    [order[i], order[r]] = [order[r]!, order[i]!];
  }

  const samples = STR.sample.wallNotes;
  const own = wallNotes();
  const textSlots = new Set(order.slice(0, 40));
  const ownSlots = new Set(order.slice(50, 70));

  const drawNote = (slot: number, text: string, color: number) => {
    const col = slot % 10;
    const row = Math.floor(slot / 10);
    const jx = (rand() - 0.5) * 7;
    const jy = (rand() - 0.5) * 6;
    const rot = (rand() - 0.5) * 0.12;
    const x = 18 + col * 116 + jx;
    const y = 16 + row * 82 + jy;
    const w = 104;
    const h = 68;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(40,26,12,0.22)';
    ctx.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);
    ctx.fillStyle = PAPER[color % PAPER.length]!;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    // 顶上的图钉
    ctx.beginPath();
    ctx.arc(0, -h / 2 + 5, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = '#7a4b3a';
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = 'italic 600 16px "Iowan Old Style", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (text) {
      const lines = wrap(ctx, text, w - 14).slice(0, 3);
      const top = -((lines.length - 1) * 17) / 2 + 6;
      lines.forEach((line, i) => ctx.fillText(line, 0, top + i * 17, w - 14));
    } else {
      // 空白便签：两道很淡的横线，像随手放的纸
      ctx.strokeStyle = 'rgba(90,70,50,0.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 14, -4 + i * 13);
        ctx.lineTo(w / 2 - 14, -4 + i * 13);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  for (const slot of order) {
    if (ownSlots.has(slot)) continue;
    if (textSlots.has(slot)) {
      const idx = order.slice(0, 40).indexOf(slot);
      drawNote(slot, samples[idx % samples.length] ?? '', slot * 7 + Math.floor(slot / 10) * 3);
    } else {
      drawNote(slot, '', slot * 7 + Math.floor(slot / 10) * 3);
    }
  }
  // 自己贴的便签最后画，压在最上面
  own.slice(0, 20).forEach((note, i) => {
    const slot = order[50 + i];
    if (slot === undefined) return;
    drawNote(slot, note.text, note.color);
  });
}

/** 一面墙上的留言墙 + 书桌，和往里一点的花台 + 圆镜 */
export function buildLobbyWall(w: World, o: { x: number; z: number }): LobbyWallHandle {
  const { kit, scene } = w;
  const face = o.x - CONFIG.hall.w / 2 + CONFIG.wallT / 2 + 0.02;
  const boardZ = o.z - 4.0;
  const flowerZ = o.z - 11.7;

  // ---------- 留言墙 ----------
  const [canvas, ctx] = makeCanvas(1200, 600);
  drawBoard(ctx);
  const texture = canvasTexture(canvas);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.4), new THREE.MeshBasicMaterial({ map: texture }));
  board.position.set(face + 0.075, 2.2, boardZ);
  board.rotation.y = Math.PI / 2;
  scene.add(board);
  // 细橡木框
  kit.box(face + 0.035, 2.2, boardZ, 0.06, 2.54, 4.94, 0x5a3b26);
  const notesLabel = textMesh(STR.lobby.notes, { height: 0.16, color: '#6b4a2e' });
  notesLabel.position.set(face + 0.05, 3.62, boardZ);
  notesLabel.rotation.y = Math.PI / 2;
  scene.add(notesLabel);
  w.proxy(face + 0.14, 2.2, boardZ, 0.08, 2.5, 4.9, STR.lobby.noteTip, () => w.hooks.noteWall());

  // 书桌：桌面、四条腿、下层搁板
  const deskX = face + 0.32;
  kit.box(deskX, 0.76, boardZ, 0.6, 0.06, 2.4, 0x8a5a38);
  for (const dx of [-0.24, 0.24]) {
    for (const dz of [-1.1, 1.1]) kit.box(deskX + dx, 0.38, boardZ + dz, 0.05, 0.76, 0.05, 0x6b4a2e);
  }
  kit.box(deskX, 0.24, boardZ, 0.5, 0.04, 2.1, 0x7a4b32);
  w.collide(deskX, boardZ, 0.62, 2.42);
  // 台灯
  kit.cyl(deskX - 0.06, 0.79, boardZ + 0.75, 0.1, 0.03, 0x2b2b33);
  kit.cyl(deskX - 0.06, 0.82, boardZ + 0.75, 0.016, 0.34, 0x2b2b33);
  kit.cone(deskX - 0.06, 1.16, boardZ + 0.75, 0.17, 0.17, 0xf0d3a6);
  kit.glowBall(deskX - 0.06, 1.1, boardZ + 0.75, 0.05, 0xffd9a0, 2.2);
  w.pointLight(deskX + 0.42, 1.5, boardZ + 0.75, 2.2, 3.5, 0xffd9b0);
  // 纸、笔筒、小木盒
  for (let i = 0; i < 3; i++) {
    kit.box(deskX + 0.02, 0.82 + i * 0.018, boardZ - 0.15, 0.22, 0.012, 0.16, [0xf6e7b4, 0xefd9e4, 0xdfe7cf][i]!);
  }
  kit.cyl(deskX + 0.1, 0.79, boardZ - 0.7, 0.05, 0.14, 0x9b6b58);
  for (const [dx, dz] of [[0.01, 0], [-0.01, 0.01]] as const) {
    kit.cyl(deskX + 0.1 + dx, 0.88, boardZ - 0.7 + dz, 0.008, 0.18, 0x4a3a2c);
  }
  kit.box(deskX, 0.83, boardZ + 0.35, 0.24, 0.08, 0.18, 0x6b4a2e);
  // 凳子：一块圆坐垫 + 三条细腿
  const sx = face + 1.15;
  const sz = boardZ + 0.95;
  kit.cyl(sx, 0.41, sz, 0.2, 0.05, 0x9b6b58);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    kit.cyl(sx + Math.sin(a) * 0.13, 0, sz + Math.cos(a) * 0.13, 0.018, 0.41, 0x6b4a2e);
  }
  w.collide(sx, sz, 0.5, 0.5);
  // 地毯
  kit.box(face + 1.25, 0.012, boardZ, 2.1, 0.02, 2.9, 0x5a4a3a);
  kit.box(face + 1.25, 0.022, boardZ, 2.0, 0.02, 2.8, 0x9a5f52);
  // 两侧的绿植和落地灯
  plant(w, face + 0.68, o.z - 0.9, 0.9);
  plant(w, face + 0.68, o.z - 7.3, 0.95);
  floorLamp(w, face + 0.62, o.z - 6.6);

  // ---------- 花台 + 圆镜 ----------
  const consoleX = face + 0.3;
  kit.box(consoleX, 0.84, flowerZ, 0.52, 0.06, 3.4, 0x8a5a38);
  for (const dz of [-1.6, 1.6]) kit.box(consoleX, 0.42, flowerZ + dz, 0.48, 0.84, 0.06, 0x6b4a2e);
  kit.box(consoleX, 0.26, flowerZ, 0.44, 0.04, 3.2, 0x7a4b32);
  w.collide(consoleX, flowerZ, 0.56, 3.42);
  const vases = [
    [-1.45, 0.22, 0xdfd6c6],
    [-1.12, 0.34, 0x9fb0a6],
    [-0.78, 0.18, 0xcbb28a],
    [-0.44, 0.42, 0xd9e2e0],
    [-0.1, 0.26, 0xc49a6a],
    [0.24, 0.36, 0xdfd6c6],
    [0.58, 0.2, 0x9fb0a6],
    [0.92, 0.3, 0xcbb28a],
    [1.26, 0.24, 0xd9e2e0],
    [1.58, 0.38, 0xc49a6a],
  ] as const;
  const blooms = [0xe8b7b0, 0xe6c46a, 0xa9b8d0, 0xd9c7e8, 0xf2ead8, 0xc98f7a];
  vases.forEach(([dz, h, color], i) => {
    const x = consoleX + (i % 2 ? 0.05 : -0.04);
    const z = flowerZ + dz;
    kit.cyl(x, 0.87, z, 0.06, h, color);
    // 一部分瓶子空着，留点余地
    if (i === 2 || i === 6 || i === 9) return;
    const base = 0.87 + h;
    const n = i % 3 === 0 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const dx = (k - (n - 1) / 2) * 0.035;
      const stem = 0.26 + ((i * 7 + k * 5) % 5) * 0.045;
      kit.cyl(x + dx * 0.4, base, z, 0.005, stem, 0x5a7a4a);
      const bx = x + dx + (k - 1) * 0.012;
      const bz = z + (k % 2 ? 0.018 : -0.018);
      kit.ball(bx, base + stem, bz, 0.055 + (k % 2) * 0.008, blooms[(i + k) % blooms.length]!, 1.15);
      kit.ball(bx - 0.028, base + stem * 0.55, bz + 0.02, 0.026, 0x6f8a5a, 1.6);
    }
    // 几枝细草
    if (i % 4 === 1) {
      for (let g = 0; g < 2; g++) kit.cone(x + 0.03 + g * 0.02, base, z - 0.02 + g * 0.03, 0.008, 0.34 + g * 0.05, 0x9aa77a);
    }
  });
  // 圆镜：用一张柔和的反光贴图，不真的做反射
  const mirror = new THREE.Mesh(new THREE.CircleGeometry(0.78, 48), new THREE.MeshBasicMaterial({ map: mirrorTexture() }));
  mirror.position.set(face + 0.06, 2.45, flowerZ);
  mirror.rotation.y = Math.PI / 2;
  scene.add(mirror);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.81, 0.038, 12, 48),
    new THREE.MeshStandardMaterial({ color: 0xb08a55, metalness: 0.45, roughness: 0.35 }),
  );
  ring.position.set(face + 0.06, 2.45, flowerZ);
  ring.rotation.y = Math.PI / 2;
  scene.add(ring);
  const flowerLabel = textMesh(STR.lobby.flowers, { height: 0.16, color: '#6b4a2e' });
  flowerLabel.position.set(face + 0.05, 3.55, flowerZ);
  flowerLabel.rotation.y = Math.PI / 2;
  scene.add(flowerLabel);
  // 地毯、灯、绿植
  kit.box(face + 1.25, 0.012, flowerZ, 2.1, 0.02, 2.9, 0x5a4a3a);
  kit.box(face + 1.25, 0.022, flowerZ, 2.0, 0.02, 2.8, 0x7c8a6a);
  floorLamp(w, face + 0.62, flowerZ + 2.0);
  plant(w, face + 0.68, o.z - 16.2, 1.2);

  const handle: LobbyWallHandle = {
    refreshNotes() {
      drawBoard(ctx);
      texture.needsUpdate = true;
    },
  };
  w.wallBoards.push(handle);
  return handle;
}

/** 一层门厅的入口：门垫、衣帽架、两个门之间的长凳和角落绿植 */
export function buildLobbyEntrance(w: World, o: { x: number; z: number }) {
  const { kit } = w;
  // 门垫
  kit.box(o.x, 0.008, o.z - 1.2, 3.0, 0.014, 1.5, 0x4f3d31);
  kit.box(o.x, 0.016, o.z - 1.2, 2.7, 0.012, 1.25, 0x8a6a4f);
  // 衣帽架 + 伞桶
  const cx = o.x + 11.15;
  const cz = o.z - 1.9;
  kit.cyl(cx, 0, cz, 0.26, 0.05, 0x5a3b26);
  kit.cyl(cx, 0.05, cz, 0.035, 1.8, 0x6b4a2e);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    kit.box(cx + Math.sin(a) * 0.17, 1.62, cz + Math.cos(a) * 0.17, 0.15, 0.018, 0.018, 0x6b4a2e, -a);
  }
  kit.cyl(cx + 0.45, 0, cz + 0.45, 0.16, 0.45, 0x7a4b32);
  w.collide(cx + 0.1, cz + 0.1, 0.9, 0.9);
  // 两个门之间的长凳
  const bx = o.x + 11.42;
  const bz = o.z - 9;
  kit.box(bx, 0.47, bz, 0.46, 0.08, 1.8, 0x8a5a38);
  kit.box(bx, 0.54, bz, 0.4, 0.06, 1.65, 0x9b6b58);
  for (const dz of [-0.75, 0.75]) {
    kit.box(bx - 0.15, 0.23, bz + dz, 0.06, 0.46, 0.06, 0x6b4a2e);
    kit.box(bx + 0.15, 0.23, bz + dz, 0.06, 0.46, 0.06, 0x6b4a2e);
  }
  kit.box(bx + 0.19, 0.8, bz, 0.06, 0.6, 1.8, 0x7a4b32);
  w.collide(bx, bz, 0.6, 1.9);
  // 角落绿植
  plant(w, o.x - 10.5, o.z - 0.9, 1.2);
  plant(w, o.x + 11.2, o.z - 16, 1.2);
}

function floorLamp(w: World, x: number, z: number) {
  const { kit } = w;
  kit.cyl(x, 0, z, 0.16, 0.03, 0x2b2b33);
  kit.cyl(x, 0.03, z, 0.018, 1.45, 0x2b2b33);
  kit.cone(x, 1.48, z, 0.22, 0.22, 0xf0d3a6);
  kit.glowBall(x, 1.56, z, 0.06, 0xffd9a0, 2.2);
  w.pointLight(x + 0.5, 1.7, z, 3.2, 5, 0xffd9b0);
  w.collide(x, z, 0.4, 0.4);
}

let mirrorTextureCache: THREE.CanvasTexture | null = null;
function mirrorTexture() {
  if (mirrorTextureCache) return mirrorTextureCache;
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#7f97ad');
  g.addColorStop(0.5, '#b7c4cb');
  g.addColorStop(1, '#a9957b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // 镜子里隐约的窗和树影
  ctx.fillStyle = 'rgba(244,234,208,0.6)';
  ctx.fillRect(62, 34, 56, 178);
  ctx.fillStyle = 'rgba(255,247,225,0.35)';
  ctx.fillRect(70, 40, 18, 166);
  ctx.fillStyle = 'rgba(44,64,52,0.4)';
  ctx.beginPath();
  ctx.ellipse(48, 218, 62, 78, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(214, 226, 56, 72, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(60,80,64,0.28)';
  ctx.beginPath();
  ctx.ellipse(160, 236, 70, 46, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(190, 20);
  ctx.lineTo(120, 240);
  ctx.stroke();
  const v = ctx.createRadialGradient(128, 128, 24, 128, 128, 128);
  v.addColorStop(0, 'rgba(255,255,255,0.0)');
  v.addColorStop(1, 'rgba(18,28,38,0.42)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 256, 256);
  mirrorTextureCache = canvasTexture(c);
  return mirrorTextureCache;
}
