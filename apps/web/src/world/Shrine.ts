import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG } from '../config';
import { slotToWall } from '../data/grid';
import type { Pet } from '../data/pets';
import { store, type OfferKind } from '../data/store';
import type { PhotoEntry } from './Batches';
import { candle, flowerStem, letter, snack, toy, vase } from './gifts';
import { canvasTexture, FONT, glowTexture, makeCanvas, textMesh } from './textures';
import type { World } from './World';

const S = CONFIG.cabinet;
/** 台面高度（柜子中心为原点） */
const FLOOR = -S.h / 2 + 0.026;
const BACK = -S.d / 2;

/** 台面上礼物的位置：相框在后方正中，礼物围着它摆开 */
const VASE_SPOTS: Array<[number, number]> = [[-0.53, -0.1], [0.53, -0.1]];
const FLOWERS_PER_VASE = 7;
const SPOTS: Record<'candle' | 'snack' | 'toy', Array<[number, number]>> = {
  candle: [[-0.37, -0.03], [0.37, -0.03], [-0.29, 0.07], [0.29, 0.07], [-0.45, 0.07], [0.45, 0.07]],
  snack: [[-0.2, 0.22], [-0.34, 0.23], [-0.48, 0.21], [-0.62, 0.22]],
  toy: [[0.2, 0.22], [0.33, 0.23], [0.46, 0.21], [0.59, 0.22]],
};
const LETTER_SPOT: [number, number] = [0, 0.215];

const T = S.wall;
const LIP = 0.018;
const STONE = 0xe3d7c5;
const INNER = 0xa89680;
const CLOTH = 0xcbbba4;
const GOLD = 0xc9a76a;
const IVORY = 0xf0e6d3;
const PLAQUE_Y = -S.h / 2 + LIP - (T + 0.085) / 2;
const LABEL_W = 1.95;
const LABEL_GAP = 0.1;
const DROP_H = 0.28;
const DROP_TIME = 0.6;

export type ShrineHit = 'letter' | 'niche' | null;

function stoneTexture() {
  const [c, ctx] = makeCanvas(256, 256);
  const px = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const cloud = Math.sin(x * 0.034) * Math.cos(y * 0.046) + Math.sin(x * 0.078 + y * 0.054) * 0.4;
      const grain = Math.sin(x * 71.37 + y * 19.17) * 1.2;
      const v = 244 + cloud * 5 + grain;
      px.data.set([v, v - 1, v - 3, 255], (y * 256 + x) * 4);
    }
  }
  ctx.putImageData(px, 0, 0);
  return canvasTexture(c);
}

let glassTex: THREE.CanvasTexture | null = null;
function glassTexture() {
  if (glassTex) return glassTex;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.fillRect(0, 0, 128, 128);
  const streak = (at: number, width: number, alpha: number) => {
    const g = ctx.createLinearGradient(0, 128, 128, 0);
    g.addColorStop(Math.max(0, at - width), 'rgba(255,255,255,0)');
    g.addColorStop(at, `rgba(255,255,255,${alpha})`);
    g.addColorStop(Math.min(1, at + width), 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  };
  streak(0.38, 0.1, 0.55);
  streak(0.56, 0.04, 0.4);
  glassTex = canvasTexture(c);
  return glassTex;
}

let nightTex: THREE.CanvasTexture | null = null;
/** 和加载页同一个底：从浅蓝紫到深蓝的柔和渐变，没有地平线 */
function nightGradient() {
  if (nightTex) return nightTex;
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createRadialGradient(256, 154, 8, 256, 154, 440);
  g.addColorStop(0, '#1d2050');
  g.addColorStop(0.62, '#0b0d24');
  g.addColorStop(1, '#0b0d24');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  nightTex = canvasTexture(c);
  return nightTex;
}

/** 把寄语折成几行，超出的用省略号收尾；中英混排都能断行 */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const tokens = text.match(/[\x21-\x7e\u00c0-\u024f]+|[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff]|\s+/g) ?? [text];
  const lines: string[] = [];
  let line = '';
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) {
      if (line) line += ' ';
      continue;
    }
    const next = line + tok;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line.trimEnd());
      line = tok;
    } else line = next;
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= maxLines) return lines;
  const shown = lines.slice(0, maxLines);
  let last = shown[maxLines - 1]!;
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  shown[maxLines - 1] = `${last}…`;
  return shown;
}

/** 单宠物视角：独立场景里的展示柜，玻璃门向两边打开 */
export class Shrine {
  readonly scene = new THREE.Scene();
  readonly center = new THREE.Vector3(0, S.y + 0.16, 0);
  readonly normal = new THREE.Vector3(0, 0, 1);
  entry: PhotoEntry | null = null;

  private root = new THREE.Group();
  private items = new THREE.Group();
  private letters = new THREE.Group();
  private doors = new THREE.Group();
  private leaves: Array<{ hinge: THREE.Group; sign: number }> = [];
  private photo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private label: THREE.Mesh | null = null;
  private plaque: THREE.Mesh | null = null;
  private placed: Record<OfferKind, THREE.Object3D[]> = { flower: [], candle: [], snack: [], toy: [], letter: [] };
  private drops: Array<{ o: THREE.Object3D; y: number; t: number }> = [];
  private time = 0;
  private opening = false;
  private doorK = 0;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private dustyValue = true;
  private gold: THREE.MeshPhysicalMaterial;
  private shiny: THREE.MeshPhysicalMaterial[] = [];
  private lamp: THREE.PointLight;
  /** 柜子背后的一团暖光：每个人的心意越多，它越亮 */
  private halo: THREE.Mesh | null = null;

  constructor(private world: World) {
    this.scene.background = nightGradient();
    this.scene.environmentIntensity = 0.24;
    const pmrem = new THREE.PMREMGenerator(world.renderer);
    const environment = new RoomEnvironment();
    const env = pmrem.fromScene(environment, 0.04);
    this.scene.environment = env.texture;
    environment.dispose();
    pmrem.dispose();

    // 夜空下的一只柜子：环境光偏蓝，暖光只从柜子上方和柜内来
    this.scene.add(new THREE.AmbientLight(0x9fb0d8, 0.22));
    this.scene.add(new THREE.HemisphereLight(0x35406e, 0x161220, 0.5));
    const key = new THREE.DirectionalLight(0xffdcb2, 1.15);
    key.position.set(2.4, 4.6, 3.4);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1024);
    Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 14 });
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x8fa2e0, 0.45);
    rim.position.set(-3.4, 2.6, -3.2);
    this.scene.add(rim, rim.target);

    const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: STONE, roughness: 0.72 });
    const inner = new THREE.MeshStandardMaterial({ color: INNER, roughness: 0.95 });
    this.gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 0.65, roughness: 0.38, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 0.5 });
    this.shiny.push(this.gold);
    this.root.position.set(0, S.y, 0);
    this.scene.add(this.root);

    const box = new THREE.BoxGeometry(1, 1, 1);
    const add = (m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, to: THREE.Object3D = this.root) => {
      const mesh = new THREE.Mesh(box, m);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };

    const OW = S.w + 2 * (T - LIP);
    const top = S.h / 2 - LIP + T;
    const bottom = -top;
    const front = S.d / 2;

    // 柜身：背板、内壁、两侧、顶、底
    add(stone, 0, 0, BACK - 0.035, OW, S.h + 2 * (T - LIP), 0.04);
    add(inner, 0, 0, BACK - 0.008, S.w, S.h, 0.016);
    for (const sx of [-1, 1]) add(stone, sx * (S.w / 2 - LIP + T / 2), 0, 0, T, S.h, S.d);
    add(stone, 0, top - T / 2, 0, OW, T, S.d);
    add(stone, 0, bottom + T / 2, 0, OW, T, S.d);
    // 顶上的两层收边和金线
    add(stone, 0, top + 0.0175, 0.02, OW + 0.06, 0.035, S.d + 0.04);
    add(stone, 0, top + 0.0525, 0.035, OW + 0.12, 0.035, S.d + 0.07);
    add(this.gold, 0, top + 0.0175, front + 0.041, OW + 0.03, 0.006, 0.006);
    // 底座 + 金线 + 名牌底板
    add(stone, 0, bottom - 0.02, 0.025, OW + 0.06, 0.04, S.d + 0.05);
    add(stone, 0, bottom - 0.0625, 0.045, OW + 0.14, 0.045, S.d + 0.09);
    add(this.gold, 0, bottom - 0.02, front + 0.051, OW + 0.03, 0.006, 0.006);
    add(stone, 0, bottom + (T - 0.085) / 2, front + 0.05, 0.7, T + 0.085, 0.1);
    add(this.gold, 0, PLAQUE_Y, front + 0.103, 0.6, 0.1, 0.008);
    // 台面上的衬布
    add(new THREE.MeshStandardMaterial({ color: CLOTH, roughness: 1 }), 0, FLOOR - 0.004, 0.01, S.w - 0.1, 0.008, S.d - 0.06);
    // 顶部灯条
    add(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe6c4).multiplyScalar(1.25) }), 0, S.h / 2 - LIP - 0.008, S.d / 2 - 0.07, S.w * 0.7, 0.014, 0.03);

    // 金框 + 象牙卡纸 + 照片
    add(this.gold, 0, 0.08, BACK + 0.02, 0.78, 0.78, 0.04);
    add(new THREE.MeshStandardMaterial({ color: IVORY, roughness: 0.9 }), 0, 0.08, BACK + 0.036, 0.72, 0.72, 0.012);
    this.photo = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.65),
      new THREE.MeshBasicMaterial({ map: world.photos.map, color: 0xe6e0da }),
    );
    this.photo.position.set(0, 0.08, BACK + 0.044);
    this.root.add(this.photo);
    this.buildDoors(add);
    this.buildStage();
    this.items.add(this.letters);
    this.root.add(this.items);

    // 柜内自己的灯
    this.lamp = new THREE.PointLight(0xffd9a8, S.light, 2.2, 2);
    this.lamp.position.set(0, S.y + 0.36, 0.08);
    this.scene.add(this.lamp);

    this.root.visible = false;
    this.scene.add(this.root);
  }

  get isOpen() {
    return this.entry !== null;
  }

  get dusty() {
    return this.dustyValue;
  }

  set dusty(on: boolean) {
    this.dustyValue = on;
  }

  /** 镜头可以在这只柜子周围转 */
  inside(x: number, _z: number, margin = 0.3) {
    return Math.abs(x - this.center.x) < 2.5 - margin;
  }

  open(entry: PhotoEntry) {
    this.entry = entry;
    this.opening = true;
    this.doorK = 0;
    this.root.visible = true;
    this.setPet(entry.pet);
    this.rebuild();
  }

  close() {
    this.opening = false;
    this.doorK = 0;
    for (const { hinge, sign } of this.leaves) hinge.rotation.y = 0;
    this.root.visible = false;
    this.entry = null;
  }

  refresh() {
    if (!this.entry) return;
    this.rebuild();
  }

  refreshPet() {
    if (!this.entry) return;
    this.setPet(this.entry.pet);
    this.rebuild();
  }

  drop(kind: OfferKind) {
    if (!this.entry) return;
    this.rebuild();
    const list = this.placed[kind];
    const o = list[list.length - 1];
    if (!o) return;
    this.drops.push({ o, y: o.position.y, t: 0 });
    o.position.y += DROP_H;
  }

  pick(clientX: number, clientY: number, camera: THREE.Camera): ShrineHit {
    if (!this.root.visible) return null;
    this.ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, camera);
    const under = (o: THREE.Object3D | null, g: THREE.Object3D) => {
      for (; o; o = o.parent) if (o === g) return true;
      return false;
    };
    const hit = this.ray.intersectObject(this.root, true).find((h) => !under(h.object, this.doors));
    if (!hit) return null;
    return under(hit.object, this.letters) ? 'letter' : 'niche';
  }

  update(dt: number) {
    this.time += dt;
    const target = this.opening ? 1 : 0;
    if (this.doorK !== target) {
      this.doorK = THREE.MathUtils.clamp(this.doorK + (target ? dt : -dt) / (S.time * 0.7), 0, 1);
      const e = this.doorK * this.doorK * (3 - 2 * this.doorK);
      const o = THREE.MathUtils.smoothstep(e, S.doors.from, 1);
      for (const { hinge, sign } of this.leaves) hinge.rotation.y = sign * S.doors.open * o;
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.t = Math.min(1, d.t + dt / DROP_TIME);
      d.o.position.y = d.y + DROP_H * Math.pow(1 - d.t, 3);
      if (d.t >= 1) this.drops.splice(i, 1);
    }
  }

  private buildDoors(add: (m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, to?: THREE.Object3D) => THREE.Mesh) {
    const gold = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.35, roughness: 0.75 });
    gold.color.multiplyScalar(0.82);
    const glass = new THREE.MeshBasicMaterial({ map: glassTexture(), color: 0xfff8ec, transparent: true, opacity: 0.085, depthWrite: false, side: THREE.DoubleSide });
    const axisX = S.w / 2 - LIP + T - 0.012;
    const leafW = axisX - 0.004;
    const leafH = S.h - 2 * LIP + 0.03;
    const bar = 0.026;
    const knob = new THREE.SphereGeometry(0.012, 12, 8);
    const brass = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.3, roughness: 0.6 });
    const pane = new THREE.PlaneGeometry(leafW - bar, leafH - bar);
    for (const sign of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(sign * axisX, 0, S.d / 2 + 0.014);
      const cx = (-sign * leafW) / 2;
      for (const sy of [-1, 1]) add(gold, cx, (sy * (leafH - bar)) / 2, 0, leafW, bar, 0.016, hinge);
      for (const sx of [-1, 1]) add(gold, cx + (sx * (leafW - bar)) / 2, 0, 0, bar, leafH, 0.016, hinge);
      const g = new THREE.Mesh(pane, glass);
      g.position.x = cx;
      g.renderOrder = 12;
      const k = new THREE.Mesh(knob, brass);
      k.position.set(-sign * (leafW - bar / 2), 0, 0.016);
      hinge.add(g, k);
      for (const y of [-0.3, 0.3]) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.07, 10), brass);
        pin.position.y = y;
        hinge.add(pin);
      }
      this.doors.add(hinge);
      this.leaves.push({ hinge, sign });
    }
    this.root.add(this.doors);
  }

  private buildStage() {
    // 柜子在夜色里悬着，没有地面和台座；背后一团柔光把它托出来
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 4.2),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffd7a4, transparent: true, opacity: 0.07, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
    );
    glow.position.set(0, S.y - 0.15, -0.9);
    glow.renderOrder = 2;
    this.halo = glow;
    this.scene.add(glow);
  }

  private setPet(pet: Pet) {
    const [u0, v0, u1, v1] = this.world.photos.uvOf(pet);
    const uv = this.photo.geometry.attributes.uv as THREE.BufferAttribute;
    uv.setXY(0, u0, v1);
    uv.setXY(1, u1, v1);
    uv.setXY(2, u0, v0);
    uv.setXY(3, u1, v0);
    uv.needsUpdate = true;
    // 照片可能落在别的图集页上；换成它自己那一页的贴图
    const tex = this.world.photos.textureOf(pet);
    const mat = this.photo.material;
    if (mat.map !== tex) {
      mat.map = tex;
      mat.needsUpdate = true;
    }

    // 灯火：所有人给它的心意合计越多，柜子里的灯和背后的光越暖
    const light = pet.light ?? 0;
    const level = light >= 100 ? 4 : light >= 50 ? 3 : light >= 25 ? 2 : light >= 10 ? 1 : 0;
    this.lamp.intensity = S.light * (1 + level * 0.13);
    if (this.halo) {
      const mat = this.halo.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.07 + level * 0.025;
      this.halo.scale.setScalar(1 + level * 0.07);
    }

    const years = [pet.birthDate?.slice(0, 4), pet.passedDate?.slice(0, 4)].filter(Boolean).join(' – ');
    const addr = slotToWall(pet.slot);
    const code = addr ? `${addr.wall}${addr.no}` : '';
    this.setLabel(pet, years, code);

    // 底座金板上刻名字，像照片墙下压在相框下面的那一块
    this.disposeText(this.plaque);
    this.plaque = textMesh(pet.name, { height: 0.056, color: '#2f1f0e', weight: '500', maxWidth: 0.52 });
    this.plaque.position.set(0, PLAQUE_Y, S.d / 2 + 0.109);
    this.plaque.renderOrder = 11;
    this.root.add(this.plaque);
  }

  private disposeText(mesh: THREE.Mesh | null) {
    if (!mesh) return;
    mesh.removeFromParent();
    const m = mesh.material as THREE.MeshBasicMaterial;
    m.map?.dispose();
    m.dispose();
    mesh.geometry.dispose();
  }

  /** 柜子上方的一面信息牌：名字、年份 · 格号、主人寄语 */
  private setLabel(pet: Pet, years: string, code: string) {
    this.disposeText(this.label);
    this.label = null;
    const W = 1024;
    const H = 340;
    const [canvas, ctx] = makeCanvas(W, H);
    const msg = pet.message?.trim() ?? '';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = '#f6e8cd';
    ctx.font = `500 76px ${FONT}`;
    const nameY = msg ? 92 : 140;
    ctx.fillText(pet.name, W / 2, nameY, 930);

    const lineY = nameY + 30;
    const grad = ctx.createLinearGradient(160, 0, 864, 0);
    grad.addColorStop(0, 'rgba(201,167,106,0)');
    grad.addColorStop(0.5, 'rgba(201,167,106,0.65)');
    grad.addColorStop(1, 'rgba(201,167,106,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(160, lineY, 704, 2);

    ctx.fillStyle = '#cdb897';
    ctx.font = `400 30px ${FONT}`;
    ctx.fillText([years, code].filter(Boolean).join('   ·   '), W / 2, lineY + 44, 900);

    if (msg) {
      ctx.fillStyle = '#e9d9ba';
      ctx.font = `italic 400 34px ${FONT}`;
      const lines = wrapLines(ctx, msg, 880, 3);
      lines.forEach((l, i) => ctx.fillText(l, W / 2, lineY + 100 + i * 46, 910));
    }

    const height = (LABEL_W * H) / W;
    this.label = new THREE.Mesh(
      new THREE.PlaneGeometry(LABEL_W, height),
      new THREE.MeshBasicMaterial({ map: canvasTexture(canvas), transparent: true, depthWrite: false }),
    );
    this.label.position.set(0, S.h / 2 + 0.07 + LABEL_GAP + height / 2, 0.02);
    this.label.renderOrder = 12;
    this.root.add(this.label);
  }

  private rebuild() {
    const pet = this.entry?.pet;
    if (!pet) return;
    this.drops.length = 0;
    this.letters.clear();
    this.items.clear();
    this.items.add(this.letters);
    for (const k of Object.keys(this.placed) as OfferKind[]) this.placed[k] = [];

    const gifts = store.gifts(pet);
    const caps = S.caps;

    const flowers = gifts.flower.slice(0, caps.flower);
    for (let vi = 0; vi * FLOWERS_PER_VASE < flowers.length; vi++) {
      const [vx, vz] = VASE_SPOTS[vi % VASE_SPOTS.length]!;
      const pot = vase();
      pot.position.set(vx, FLOOR, vz);
      flowers.slice(vi * FLOWERS_PER_VASE, (vi + 1) * FLOWERS_PER_VASE).forEach((v, j) => {
        const stem = flowerStem(v, 0.21 + 0.03 * (j % 4));
        stem.rotation.z = j === 0 ? 0 : 0.17 + 0.07 * (j % 3);
        const holder = new THREE.Group();
        holder.add(stem);
        holder.position.y = 0.03;
        holder.rotation.y = j * 2.4 + vi;
        pot.add(holder);
        this.placed.flower.push(holder);
      });
      this.items.add(pot);
    }

    const place = (kind: 'candle' | 'snack' | 'toy', make: (v: number, i: number) => THREE.Object3D) => {
      gifts[kind].slice(0, caps[kind]).forEach((v, i) => {
        const [x, z] = SPOTS[kind][i % SPOTS[kind].length]!;
        const o = make(v, i);
        o.position.set(x, FLOOR, z);
        if (kind !== 'candle') o.rotation.y = i * 1.7 + 0.4;
        this.items.add(o);
        this.placed[kind].push(o);
      });
    };
    place('candle', (v) => candle(v));
    place('snack', snack);
    place('toy', toy);

    const n = Math.min(store.counts(pet).letter, caps.letter);
    for (let i = 0; i < n; i++) {
      const o = letter();
      o.position.set(LETTER_SPOT[0] + (i % 2 ? 0.012 : -0.01), FLOOR + i * 0.0068, LETTER_SPOT[1] - (i % 3) * 0.006);
      o.rotation.y = ((i * 0.37) % 1 - 0.5) * 0.5;
      this.letters.add(o);
      this.placed.letter.push(o);
    }
  }
}
