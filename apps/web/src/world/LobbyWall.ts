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
  const textSlots = new Set(order.slice(0, 50));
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
      const idx = order.slice(0, 50).indexOf(slot);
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
  // 还没贴满时，剩下的位置也先用示例填着，墙上不留空位
  for (let i = own.length; i < 20; i++) {
    const slot = order[50 + i];
    if (slot === undefined) continue;
    drawNote(slot, samples[(50 + i) % samples.length] ?? '', slot * 7 + Math.floor(slot / 10) * 3);
  }
}

/** 一面墙往里的留言墙 + 书桌；近入口的位置留给总览图 */
export function buildLobbyWall(w: World, o: { x: number; z: number }): LobbyWallHandle {
  const { kit, scene } = w;
  const face = o.x - CONFIG.hall.w / 2 + CONFIG.wallT / 2 + 0.02;
  const boardZ = o.z - 11.7;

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

  // 两侧的绿植和落地灯
  // 近入口这一段现在放总览图，两边各一盆绿植和一盏灯
  plant(w, face + 0.68, o.z - 1.0, 1.0);
  plant(w, face + 0.68, o.z - 7.0, 1.0);
  floorLamp(w, face + 0.62, o.z - 6.2);
  // 留言墙两端
  plant(w, face + 0.68, o.z - 15.2, 1.05);
  floorLamp(w, face + 0.62, o.z - 15.8);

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

