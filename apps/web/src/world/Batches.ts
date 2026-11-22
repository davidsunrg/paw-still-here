import * as THREE from 'three';
import type { Pet } from '../data/pets';
import { canvasTexture, drawPaw, drawPortrait, FONT, makeCanvas } from './textures';

export interface PhotoEntry {
  pet: Pet;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  rotY: number;
  w: number;
  h: number;
  /** 它固定落在第几页图集 */
  page: number;
  /** 这一页几何体里的第几个四边形 */
  quad: number;
}

/** 把一批朝向任意的矩形合并进一个几何体 */
class QuadBatch {
  private pos: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  private n = 0;
  private attr?: THREE.BufferAttribute;

  /** uv: [u0, vBottom, u1, vTop]；返回四边形序号 */
  quad(center: THREE.Vector3, rotY: number, w: number, h: number, uv: [number, number, number, number]) {
    const rx = Math.cos(rotY) * (w / 2);
    const rz = -Math.sin(rotY) * (w / 2);
    const { x, y, z } = center;
    const hh = h / 2;
    this.pos.push(
      x - rx, y - hh, z - rz,
      x + rx, y - hh, z + rz,
      x + rx, y + hh, z + rz,
      x - rx, y + hh, z - rz,
    );
    const [u0, v0, u1, v1] = uv;
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    const b = this.n * 4;
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    return this.n++;
  }

  /** 换掉某一个四边形的 UV（走近加载、走远回收时用） */
  setUv(index: number, uv: [number, number, number, number]) {
    if (index < 0 || index >= this.n) return;
    const [u0, v0, u1, v1] = uv;
    const i = index * 8;
    this.uv[i] = u0;
    this.uv[i + 1] = v0;
    this.uv[i + 2] = u1;
    this.uv[i + 3] = v0;
    this.uv[i + 4] = u1;
    this.uv[i + 5] = v1;
    this.uv[i + 6] = u0;
    this.uv[i + 7] = v1;
    if (!this.attr) return;
    const b = index * 4;
    this.attr.setXY(b, u0, v0);
    this.attr.setXY(b + 1, u1, v0);
    this.attr.setXY(b + 2, u1, v1);
    this.attr.setXY(b + 3, u0, v1);
    this.attr.needsUpdate = true;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    this.attr = new THREE.Float32BufferAttribute(this.uv, 2);
    g.setAttribute('uv', this.attr);
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

interface PhotoPage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  quads: QuadBatch;
  mesh?: THREE.Mesh;
}

/** 同时保留几页图集：走近的照片放进这些格子，走远后回收给别的宠物 */
const PHOTO_PAGES = 4;
const PLACEHOLDER_CELL = 0;
const STREAM_RADIUS = 24;
const EVICT_RADIUS = 34;

/**
 * 所有宠物照片共用几页图集。远处只显示一张暖色空白，走到附近才把它的照片/画像
 * 画进一个格子；格子满了就回收最远的那一张。这样几千个位置也不需要几千张纹理。
 */
export class PhotoBatch {
  static readonly CELL = 204;
  static readonly COLS = 10;
  static readonly SIZE = 2048;
  static readonly PER_PAGE = PhotoBatch.COLS * Math.floor(PhotoBatch.SIZE / PhotoBatch.CELL);

  readonly entries: PhotoEntry[] = [];
  readonly meshes: THREE.Mesh[] = [];
  private pages: PhotoPage[] = [];
  private pageEntries: PhotoEntry[][] = [];
  private cellOf = new Map<string, number>();
  /** 每一格现在属于哪只宠物：异步照片回来时避免盖住已经换掉的格子 */
  private cellOwner: string[][] = [];
  private freeCells: number[][] = [];
  private loaded = new Map<string, PhotoEntry>();
  private entryById = new Map<string, PhotoEntry>();
  private nextStreamAt = 0;

  constructor() {
    for (let p = 0; p < PHOTO_PAGES; p++) {
      const page = this.ensurePage(p);
      this.drawPlaceholder(page);
      this.pageEntries[p] = [];
      this.cellOwner[p] = [];
      this.freeCells[p] = [];
      for (let c = PhotoBatch.PER_PAGE - 1; c > PLACEHOLDER_CELL; c--) this.freeCells[p]!.push(c);
    }
  }

  private static rect(index: number) {
    const { CELL, COLS } = PhotoBatch;
    return { x: (index % COLS) * CELL, y: Math.floor(index / COLS) * CELL };
  }

  private ensurePage(pageIndex: number) {
    while (this.pages.length <= pageIndex) {
      const [canvas, ctx] = makeCanvas(PhotoBatch.SIZE, PhotoBatch.SIZE);
      this.pages.push({ canvas, ctx, texture: canvasTexture(canvas), quads: new QuadBatch() });
    }
    return this.pages[pageIndex]!;
  }

  /** 还没加载的格子显示一张暖色空白 + 小爪印 */
  private drawPlaceholder(page: PhotoPage) {
    const { CELL } = PhotoBatch;
    const { x, y } = PhotoBatch.rect(PLACEHOLDER_CELL);
    page.ctx.fillStyle = '#efe9df';
    page.ctx.fillRect(x, y, CELL, CELL);
    page.ctx.strokeStyle = 'rgba(150,138,118,0.22)';
    page.ctx.lineWidth = 2;
    page.ctx.strokeRect(x + 3, y + 3, CELL - 6, CELL - 6);
    drawPaw(page.ctx, x + CELL / 2, y + CELL * 0.42, 52, 'rgba(150,138,118,0.32)');
    page.texture.needsUpdate = true;
  }

  /** 每只宠物固定落在哪一页：按 id 打散，保证几页都用上 */
  private pageOf(pet: Pet) {
    let h = 0;
    for (let i = 0; i < pet.id.length; i++) h = (h * 31 + pet.id.charCodeAt(i)) | 0;
    return Math.abs(h) % PHOTO_PAGES;
  }

  private uvAt(at: { page: number; index: number }): [number, number, number, number] {
    const { CELL, COLS, SIZE } = PhotoBatch;
    const inset = 2;
    const cx = (at.index % COLS) * CELL;
    const cy = Math.floor(at.index / COLS) * CELL;
    return [
      (cx + inset) / SIZE,
      1 - (cy + CELL - inset) / SIZE,
      (cx + CELL - inset) / SIZE,
      1 - (cy + inset) / SIZE,
    ];
  }

  private setQuadUv(entry: PhotoEntry, cell: number) {
    this.pages[entry.page]?.quads.setUv(entry.quad, this.uvAt({ page: entry.page, index: cell }));
  }

  /** 把一只宠物的画像/照片画进某一格 */
  private drawCell(pageIndex: number, cell: number, pet: Pet) {
    const page = this.pages[pageIndex];
    if (!page) return;
    const { CELL } = PhotoBatch;
    const { x, y } = PhotoBatch.rect(cell);
    drawPortrait(page.ctx, x, y, CELL, pet);
    page.texture.needsUpdate = true;
    if (pet.photoUrl) this.loadPhoto(pageIndex, cell, pet.photoUrl, pet.id);
  }

  /** 真实照片加载完成后，以「裁剪填满」的方式覆盖占位画像 */
  private loadPhoto(pageIndex: number, cell: number, url: string, ownerId: string) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.cellOwner[pageIndex]?.[cell] !== ownerId) return;
      const page = this.pages[pageIndex];
      if (!page) return;
      const { CELL } = PhotoBatch;
      const { x, y } = PhotoBatch.rect(cell);
      const s = Math.min(img.width, img.height);
      page.ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, x, y, CELL, CELL);
      page.texture.needsUpdate = true;
    };
    img.src = url;
  }

  private isLoaded(entry: PhotoEntry) {
    return (this.cellOf.get(entry.pet.id) ?? PLACEHOLDER_CELL) > PLACEHOLDER_CELL;
  }

  /** 把一只宠物放进它那一页的一个空格；没空格就回收这一页里离玩家最远的一张 */
  private load(entry: PhotoEntry, center: THREE.Vector3) {
    const page = entry.page;
    let cell = this.freeCells[page]?.pop();
    if (cell === undefined) {
      let far: PhotoEntry | null = null;
      let farD = -1;
      for (const e of this.loaded.values()) {
        if (e.page !== page) continue;
        const d = Math.hypot(e.center.x - center.x, e.center.z - center.z);
        if (d > farD) {
          farD = d;
          far = e;
        }
      }
      if (!far) return false;
      cell = this.cellOf.get(far.pet.id)!;
      this.unload(far);
    }
    if (cell === undefined) return false;
    this.cellOf.set(entry.pet.id, cell);
    this.cellOwner[page]![cell] = entry.pet.id;
    this.loaded.set(entry.pet.id, entry);
    this.drawCell(page, cell, entry.pet);
    this.setQuadUv(entry, cell);
    return true;
  }

  private unload(entry: PhotoEntry) {
    const cell = this.cellOf.get(entry.pet.id) ?? PLACEHOLDER_CELL;
    if (cell <= PLACEHOLDER_CELL) return;
    this.cellOwner[entry.page]![cell] = '';
    this.freeCells[entry.page]!.push(cell);
    this.cellOf.set(entry.pet.id, PLACEHOLDER_CELL);
    this.loaded.delete(entry.pet.id);
    this.setQuadUv(entry, PLACEHOLDER_CELL);
  }

  /** 每帧（节流）调用：加载身边的照片，回收走远的 */
  stream(center: THREE.Vector3, now = performance.now()) {
    if (now < this.nextStreamAt) return;
    this.nextStreamAt = now + 220;
    const near: Array<{ e: PhotoEntry; d: number }> = [];
    for (const e of this.entries) {
      const d = Math.hypot(e.center.x - center.x, e.center.z - center.z);
      if (d <= STREAM_RADIUS) near.push({ e, d });
      else if (d > EVICT_RADIUS && this.isLoaded(e)) this.unload(e);
    }
    near.sort((a, b) => a.d - b.d);
    let budget = 24;
    for (const { e } of near) {
      if (budget <= 0) break;
      if (this.isLoaded(e)) continue;
      if (this.load(e, center)) budget--;
    }
  }

  /** 纪念角打开前，确保这只宠物的照片已经被画进图集 */
  ensure(pet: Pet) {
    const entry = this.entryById.get(pet.id);
    if (!entry || this.isLoaded(entry)) return;
    this.load(entry, entry.center);
  }

  /** 换掉某一格：已经加载就原地重画，否则等走到附近再画 */
  replace(slot: number, oldId: string, pet: Pet) {
    void slot;
    const entry = this.entryById.get(oldId);
    if (!entry) return;
    this.entryById.delete(oldId);
    entry.pet = pet;
    this.entryById.set(pet.id, entry);
    const cell = this.cellOf.get(oldId) ?? PLACEHOLDER_CELL;
    this.cellOf.delete(oldId);
    if (cell > PLACEHOLDER_CELL) {
      this.cellOwner[entry.page]![cell] = pet.id;
      this.cellOf.set(pet.id, cell);
      this.loaded.delete(oldId);
      this.loaded.set(pet.id, entry);
      this.drawCell(entry.page, cell, pet);
    } else {
      this.cellOf.set(pet.id, PLACEHOLDER_CELL);
    }
  }

  /** 第一页的纹理；纪念角打开时会按宠物切到它所在的页 */
  get map() {
    return this.pages[0]!.texture;
  }

  /** 这只宠物所在的图集页纹理 */
  textureOf(pet: Pet): THREE.CanvasTexture {
    const entry = this.entryById.get(pet.id);
    return this.pages[entry?.page ?? 0]!.texture;
  }

  /** 某只宠物在图集里的范围：[u0, vBottom, u1, vTop] */
  uvOf(pet: Pet): [number, number, number, number] {
    this.ensure(pet);
    const entry = this.entryById.get(pet.id);
    const page = entry?.page ?? 0;
    const cell = this.cellOf.get(pet.id) ?? PLACEHOLDER_CELL;
    return this.uvAt({ page, index: cell });
  }

  add(pet: Pet, center: THREE.Vector3, rotY: number, w: number, h: number) {
    const pageIndex = this.pageOf(pet);
    const page = this.pages[pageIndex]!;
    const quad = page.quads.quad(center, rotY, w, h, this.uvAt({ page: pageIndex, index: PLACEHOLDER_CELL }));
    const entry: PhotoEntry = {
      pet,
      center: center.clone(),
      normal: new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY)),
      rotY,
      w,
      h,
      page: pageIndex,
      quad,
    };
    this.entries.push(entry);
    this.pageEntries[pageIndex]!.push(entry);
    this.entryById.set(pet.id, entry);
    this.cellOf.set(pet.id, PLACEHOLDER_CELL);
    return entry;
  }

  build(parent: THREE.Object3D) {
    for (const page of this.pages) {
      const mat = new THREE.MeshBasicMaterial({ map: page.texture });
      page.mesh = new THREE.Mesh(page.quads.geometry(), mat);
      page.mesh.frustumCulled = false;
      parent.add(page.mesh);
      this.meshes.push(page.mesh);
    }
  }

  /** 由射线命中的图集页和三角面序号反查是哪张照片 */
  entryOfFace(mesh: THREE.Mesh, faceIndex: number) {
    const pageIndex = this.pages.findIndex((p) => p.mesh === mesh);
    if (pageIndex < 0) return undefined;
    return this.pageEntries[pageIndex]?.[Math.floor(faceIndex / 2)];
  }

  /** 换楼层时把这一层的照片网格和纹理整个释放 */
  dispose() {
    for (const page of this.pages) {
      page.mesh?.removeFromParent();
      page.mesh?.geometry.dispose();
      (page.mesh?.material as THREE.Material | undefined)?.dispose();
      page.texture.dispose();
    }
    this.pages = [];
    this.meshes.length = 0;
    this.entries.length = 0;
    this.pageEntries = [];
    this.cellOf.clear();
    this.cellOwner = [];
    this.freeCells = [];
    this.loaded.clear();
    this.entryById.clear();
  }
}

/**
 * 照片下面的一块小铭牌：名字 + 年份 · 格号。
 * 256×64 一格，2048² 正好 1024 个，一层 1920 格用两页。
 */
export class PlateBatch {
  private static readonly CW = 256;
  private static readonly CH = 64;
  private static readonly W = 2048;
  private static readonly H = 2048;
  private static readonly PER_PAGE = (PlateBatch.W / PlateBatch.CW) * (PlateBatch.H / PlateBatch.CH);

  private pages: LabelPage[] = [];
  private count = 0;

  add(name: string, sub: string, center: THREE.Vector3, rotY: number, w: number, h: number) {
    const { CW, CH, W, H, PER_PAGE } = PlateBatch;
    const index = this.count++;
    const page = this.ensurePage(Math.floor(index / PER_PAGE));
    const local = index % PER_PAGE;
    this.paint(page, local, name, sub);
    const cols = W / CW;
    const x = (local % cols) * CW;
    const y = Math.floor(local / cols) * CH;
    page.quads.quad(center, rotY, w, h, [x / W, 1 - (y + CH) / H, (x + CW) / W, 1 - y / H]);
    return index;
  }

  private ensurePage(pageIndex: number) {
    while (this.pages.length <= pageIndex) {
      const [canvas, ctx] = makeCanvas(PlateBatch.W, PlateBatch.H);
      this.pages.push({ canvas, ctx, quads: new QuadBatch() });
    }
    return this.pages[pageIndex]!;
  }

  private paint(page: LabelPage, local: number, name: string, sub: string) {
    const { CW, CH, W } = PlateBatch;
    const cols = W / CW;
    const x = (local % cols) * CW;
    const y = Math.floor(local / cols) * CH;
    const ctx = page.ctx;
    ctx.clearRect(x, y, CW, CH);
    // 奶油色小牌 + 细黄铜边；不是黑框
    ctx.fillStyle = 'rgba(40,26,12,0.18)';
    ctx.fillRect(x + 5, y + 5, CW - 10, CH - 10);
    ctx.fillStyle = '#f4ebdc';
    ctx.fillRect(x + 4, y + 4, CW - 8, CH - 8);
    ctx.strokeStyle = '#b08a55';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 6, y + 6, CW - 12, CH - 12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3f2f20';
    ctx.font = 'italic 600 26px "Iowan Old Style", Georgia, serif';
    ctx.fillText(name, x + CW / 2, y + 23, CW - 24);
    if (sub) {
      ctx.fillStyle = '#7a6652';
      ctx.font = `500 11px ${FONT}`;
      ctx.fillText(sub, x + CW / 2, y + 47, CW - 24);
    }
  }

  build(parent: THREE.Object3D) {
    for (const page of this.pages) {
      page.texture = canvasTexture(page.canvas);
      const mat = new THREE.MeshBasicMaterial({ map: page.texture, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(page.quads.geometry(), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 11;
      parent.add(mesh);
      page.mesh = mesh;
    }
  }

  dispose() {
    for (const page of this.pages) {
      page.mesh?.removeFromParent();
      page.mesh?.geometry.dispose();
      (page.mesh?.material as THREE.Material | undefined)?.dispose();
      page.texture?.dispose();
    }
    this.pages = [];
    this.count = 0;
  }
}

/** 相框下方的小名牌，按页合并成图集；超过一页自动开下一页 */
interface LabelPage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  quads: QuadBatch;
  texture?: THREE.CanvasTexture;
  mesh?: THREE.Mesh;
}

export class LabelBatch {
  private static readonly CW = 256;
  private static readonly CH = 64;
  private static readonly W = 2048;
  private static readonly H = 2048;
  private static readonly PER_PAGE = (LabelBatch.W / LabelBatch.CW) * (LabelBatch.H / LabelBatch.CH);

  private pages: LabelPage[] = [];
  private count = 0;

  /** tag 是写在名牌左角的小字（格号）；blank 为 true 时是空格子的名牌：石色、只有格号 */
  add(text: string, center: THREE.Vector3, rotY: number, w: number, h: number, tag = '', blank = false) {
    const { CW, CH, W, H, PER_PAGE } = LabelBatch;
    const index = this.count++;
    const pageIndex = Math.floor(index / PER_PAGE);
    const local = index % PER_PAGE;
    const page = this.ensurePage(pageIndex);
    this.paint(page, local, text, tag, blank);
    const cols = W / CW;
    const x = (local % cols) * CW;
    const y = Math.floor(local / cols) * CH;
    page.quads.quad(center, rotY, w, h, [x / W, 1 - (y + CH) / H, (x + CW) / W, 1 - y / H]);
    return index;
  }

  /** 换掉某一格的文字：图集里的位置和墙面上的牌子都不动 */
  update(index: number, text: string, tag = '', blank = false) {
    if (index < 0 || index >= this.count) return;
    const pageIndex = Math.floor(index / LabelBatch.PER_PAGE);
    const page = this.pages[pageIndex];
    if (!page) return;
    this.paint(page, index % LabelBatch.PER_PAGE, text, tag, blank);
    if (page.texture) page.texture.needsUpdate = true;
  }

  private ensurePage(pageIndex: number) {
    while (this.pages.length <= pageIndex) {
      const [canvas, ctx] = makeCanvas(LabelBatch.W, LabelBatch.H);
      this.pages.push({ canvas, ctx, quads: new QuadBatch() });
    }
    return this.pages[pageIndex]!;
  }

  private paint(page: LabelPage, local: number, text: string, tag: string, blank: boolean) {
    const { CW, CH, W } = LabelBatch;
    const cols = W / CW;
    const x = (local % cols) * CW;
    const y = Math.floor(local / cols) * CH;
    const ctx = page.ctx;
    const g = ctx.createLinearGradient(0, y, 0, y + CH);
    g.addColorStop(0, blank ? '#8d8880' : '#e9d3a2');
    g.addColorStop(1, blank ? '#7a756e' : '#c9a868');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, CW, CH);
    ctx.strokeStyle = blank ? 'rgba(40,36,32,0.4)' : 'rgba(90,60,20,0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 3, y + 3, CW - 6, CH - 6);
    ctx.textBaseline = 'middle';
    if (blank) {
      ctx.fillStyle = 'rgba(30,27,24,0.7)';
      ctx.font = `500 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(tag, x + CW / 2, y + CH / 2 + 2);
    } else {
      const left = tag ? 44 : 0;
      if (tag) {
        ctx.fillStyle = 'rgba(90,60,20,0.8)';
        ctx.font = `500 23px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(tag, x + 11, y + CH / 2 + 2);
      }
      ctx.fillStyle = '#3d2a14';
      ctx.font = `600 32px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(text, x + (CW + left) / 2, y + CH / 2 + 2, CW - 20 - left);
    }
  }

  build(parent: THREE.Object3D) {
    for (const page of this.pages) {
      page.texture = canvasTexture(page.canvas);
      const mat = new THREE.MeshBasicMaterial({ map: page.texture, color: 0xc8c0b4 });
      const mesh = new THREE.Mesh(page.quads.geometry(), mat);
      mesh.frustumCulled = false;
      parent.add(mesh);
      page.mesh = mesh;
    }
  }

  /** 换楼层时释放这一层的铭牌网格和纹理 */
  dispose() {
    for (const page of this.pages) {
      page.mesh?.removeFromParent();
      page.mesh?.geometry.dispose();
      (page.mesh?.material as THREE.Material | undefined)?.dispose();
      page.texture?.dispose();
    }
    this.pages = [];
    this.count = 0;
  }
}
