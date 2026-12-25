import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG } from '../config';
import type { Pet } from '../data/pets';
import { store, type OfferKind } from '../data/store';
import type { PhotoEntry } from './Batches';
import { candle, flowerStem, letter, snack, toy, vase } from './gifts';
import { canvasTexture, glowTexture, makeCanvas } from './textures';
import type { World } from './World';

const S = CONFIG.memorial;

/**
 * 坐标：root 的原点是构图中心（墙面上），+Z 朝向镜头，墙面在 z = 0。
 * 架面高度、相框位置都相对这个中心。
 */
const SHELF_TOP = S.shelf.y;
const PHOTO_Y = SHELF_TOP + S.photo.gap + S.photo.size / 2;
const PHOTO_TOP = PHOTO_Y + S.photo.size / 2;
const LAMP_Y = PHOTO_TOP + 0.12;

/** 架面上礼物的位置 [x, 离墙多远]：两只花瓶在两端，蜡烛在相框两侧，零食在左、玩具在右，信靠在相框脚下 */
const VASE_X = S.shelf.w / 2 - 0.13;
const VASE_SPOTS: Array<[number, number]> = [[-VASE_X, 0.13], [VASE_X, 0.13]];
const FLOWERS_PER_VASE = 7;
const SPOTS: Record<'candle' | 'snack' | 'toy', Array<[number, number]>> = {
  candle: [[-0.5, 0.1], [0.5, 0.1], [-0.41, 0.2], [0.41, 0.2], [-0.59, 0.21], [0.59, 0.21]],
  snack: [[-0.27, 0.2], [-0.14, 0.21], [-0.21, 0.09], [-0.34, 0.1]],
  toy: [[0.27, 0.2], [0.14, 0.21], [0.21, 0.09], [0.34, 0.1]],
};
/** 信立着靠在墙上：倾角（弧度，π/2 是完全竖直）和信封的半高 */
const LETTER_LEAN = 1.3;
const LETTER_HALF = 0.0575;

const PLASTER = 0xd9c4a6;
const OAK = 0xc29a6c;
const OAK_DARK = 0x8a6645;
const GOLD = 0xc9a76a;
const IVORY = 0xf0e6d3;
const LAMP_COOL = new THREE.Color(0xffe0bd);
const LAMP_WARM = new THREE.Color(0xffc27e);
const DROP_H = 0.28;
const DROP_TIME = 0.6;

export type ShrineHit = 'letter' | 'niche' | null;

/** 灰泥墙：可平铺的柔和云斑加一层细颗粒 */
function plasterTexture() {
  const N = 256;
  const [c, ctx] = makeCanvas(N, N);
  const px = ctx.createImageData(N, N);
  const w = (Math.PI * 2) / N;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const cloud = Math.sin(x * w) * Math.cos(y * w * 2) + Math.sin((x * 3 + y * 2) * w) * 0.45 + Math.cos((x - y * 4) * w) * 0.3;
      const v = 240 + cloud * 4.5 + (rand() - 0.5) * 9;
      px.data.set([v, v - 1, v - 3, 255], (y * N + x) * 4);
    }
  }
  ctx.putImageData(px, 0, 0);
  const t = canvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 橡木：沿长边的细木纹 */
function oakTexture() {
  const [c, ctx] = makeCanvas(512, 64);
  ctx.fillStyle = '#f2ece4';
  ctx.fillRect(0, 0, 512, 64);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const y = rand() * 64;
    ctx.strokeStyle = `rgba(90,58,30,${0.03 + rand() * 0.08})`;
    ctx.lineWidth = 0.6 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + (rand() - 0.5) * 7, 340, y + (rand() - 0.5) * 7, 512, y + (rand() - 0.5) * 4);
    ctx.stroke();
  }
  return canvasTexture(c);
}

/** 单宠物视角：独立场景里的一面暖色灰泥墙，正中挂着大相框，下面一块宽木架，顶上一盏画灯 */
export class Shrine {
  readonly scene = new THREE.Scene();
  readonly center = new THREE.Vector3(0, S.y, 0);
  readonly normal = new THREE.Vector3(0, 0, 1);
  entry: PhotoEntry | null = null;

  private root = new THREE.Group();
  private items = new THREE.Group();
  private letters = new THREE.Group();
  private photo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private placed: Record<OfferKind, THREE.Object3D[]> = { flower: [], candle: [], snack: [], toy: [], letter: [] };
  private drops: Array<{ o: THREE.Object3D; y: number; t: number }> = [];
  private time = 0;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private dustyValue = true;
  /** 画灯：心意越多越亮、越暖 */
  private lamp: THREE.SpotLight;
  /** 画灯打在墙上的一团暖光 */
  private pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** 架上蜡烛合起来的一点烛光 */
  private candleLight: THREE.PointLight;
  private candleGlow = 0;

  constructor(private world: World) {
    this.scene.background = new THREE.Color(0x2a2018);
    this.scene.environmentIntensity = 0.22;
    const pmrem = new THREE.PMREMGenerator(world.renderer);
    const environment = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(environment, 0.04).texture;
    environment.dispose();
    pmrem.dispose();

    // 一间暗下来的屋子：很弱的暖色底光，其余的亮度都来自画灯和烛火
    this.scene.add(new THREE.HemisphereLight(0xffe6c8, 0x4a3626, 0.27));

    this.lamp = new THREE.SpotLight(LAMP_COOL, S.light, 8, 0.41, 1, 2);
    // 灯位偏正面：架子落在墙上的影子只有托架那么长，不会拖成一大片
    this.lamp.position.set(0, S.y + 0.95, 2.4);
    this.lamp.target.position.set(0, S.y - 0.05, 0);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.setScalar(1024);
    this.lamp.shadow.bias = -0.0004;
    this.lamp.shadow.normalBias = 0.006;
    this.lamp.shadow.intensity = 0.7;
    this.lamp.shadow.camera.near = 0.8;
    this.lamp.shadow.camera.far = 5;
    this.scene.add(this.lamp, this.lamp.target);

    this.candleLight = new THREE.PointLight(0xffb45a, 0, 1.8, 2);
    this.candleLight.position.set(0, S.y + SHELF_TOP + 0.3, 0.36);
    this.scene.add(this.candleLight);

    // 墙铺得比任何画幅都大，边缘永远在画面之外；它不算「点到了东西」，点空墙等于点外面
    const plaster = plasterTexture();
    plaster.repeat.set(S.wall.w / 1.6, S.wall.h / 1.6);
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(S.wall.w, S.wall.h),
      new THREE.MeshStandardMaterial({ map: plaster, color: PLASTER, roughness: 0.96 }),
    );
    wall.position.set(0, S.y, 0);
    wall.receiveShadow = true;
    this.scene.add(wall);

    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 3.4),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffcf96, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.pool.position.set(0, S.y + PHOTO_Y * 0.6, 0.002);
    this.pool.renderOrder = 1;
    this.scene.add(this.pool);

    this.root.position.copy(this.center);
    this.photo = this.buildFrame();
    this.buildShelf();
    this.items.add(this.letters);
    this.root.add(this.items);
    this.root.visible = false;
    this.scene.add(this.root);
  }

  get isOpen() {
    return this.entry !== null;
  }

  /** 高画质才让画灯投影 */
  get dusty() {
    return this.dustyValue;
  }

  set dusty(on: boolean) {
    this.dustyValue = on;
    this.lamp.castShadow = on;
  }

  /** 镜头正对墙，只在很小的角度里左右偏（幅度由 CONFIG.camera.focusTurn 定），这里不再另设边界 */
  inside(_x: number, z: number) {
    return z > this.center.z;
  }

  open(entry: PhotoEntry) {
    this.entry = entry;
    this.root.visible = true;
    this.setPet(entry.pet);
    this.rebuild();
  }

  close() {
    this.drops.length = 0;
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
    const hit = this.ray.intersectObject(this.root, true)[0];
    if (!hit) return null;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o === this.letters) return 'letter';
    return 'niche';
  }

  update(dt: number) {
    this.time += dt;
    const t = this.time;
    this.candleLight.intensity = this.candleGlow * (0.88 + 0.12 * Math.sin(t * 9.1) * Math.sin(t * 5.3 + 1.2));
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.t = Math.min(1, d.t + dt / DROP_TIME);
      d.o.position.y = d.y + DROP_H * Math.pow(1 - d.t, 3);
      if (d.t >= 1) this.drops.splice(i, 1);
    }
  }

  private box(m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, shadow = true) {
    const mesh = new THREE.Mesh(BOX, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  /** 金框 + 象牙卡纸 + 照片，框顶上一盏黄铜画灯 */
  private buildFrame() {
    const P = S.photo;
    const gold = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.65, roughness: 0.5, envMapIntensity: 0.5 });
    const bar = P.size * 0.065;
    const edge = (P.size - bar) / 2;
    this.box(gold, 0, PHOTO_Y, 0.018, P.size, P.size, 0.036);
    for (const s of [-1, 1]) {
      this.box(gold, 0, PHOTO_Y + s * edge, 0.03, P.size, bar, 0.06);
      this.box(gold, s * edge, PHOTO_Y, 0.03, bar, P.size, 0.06);
    }
    const mat = P.size - bar * 2;
    this.box(new THREE.MeshStandardMaterial({ color: IVORY, roughness: 0.9 }), 0, PHOTO_Y, 0.04, mat, mat, 0.008, false);
    const side = mat * P.image;
    const photo = new THREE.Mesh(
      new THREE.PlaneGeometry(side, side),
      new THREE.MeshBasicMaterial({ map: this.world.photos.map, color: 0xe6e0da }),
    );
    photo.position.set(0, PHOTO_Y, 0.0455);
    this.root.add(photo);

    const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.7, roughness: 0.42 });
    const reach = 0.2;
    this.box(brass, 0, LAMP_Y, 0.008, 0.09, 0.05, 0.016, false);
    this.box(brass, 0, LAMP_Y, reach / 2, 0.014, 0.014, reach, false);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, P.size * 0.52, 14), brass);
    shade.rotation.z = Math.PI / 2;
    shade.position.set(0, LAMP_Y, reach);
    this.root.add(shade);
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe6c4).multiplyScalar(1.1) });
    this.box(strip, 0, LAMP_Y - 0.021, reach - 0.004, P.size * 0.46, 0.006, 0.018, false);
    return photo;
  }

  /** 浅橡木架板，前沿一条深色收边，底下两只托架 */
  private buildShelf() {
    const { w, d, t } = S.shelf;
    const oak = new THREE.MeshStandardMaterial({ map: oakTexture(), color: OAK, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: OAK_DARK, roughness: 0.8 });
    this.box(oak, 0, SHELF_TOP - t / 2, d / 2, w, t, d);
    this.box(dark, 0, SHELF_TOP - t - 0.006, d / 2 - 0.012, w - 0.05, 0.012, d - 0.024);
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.2);
      this.box(dark, x, SHELF_TOP - t - 0.1, 0.014, 0.034, 0.2, 0.028);
      this.box(dark, x, SHELF_TOP - t - 0.026, d * 0.36, 0.034, 0.028, d * 0.72);
    }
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

    // 灯火：所有人给它的心意合计越多，画灯越亮、越暖，墙上的那团光也越大
    const light = pet.light ?? 0;
    const level = light >= 100 ? 4 : light >= 50 ? 3 : light >= 25 ? 2 : light >= 10 ? 1 : 0;
    this.lamp.intensity = S.light * (1 + level * 0.13);
    this.lamp.color.lerpColors(LAMP_COOL, LAMP_WARM, level / 4);
    this.pool.material.opacity = 0.06 + level * 0.025;
    this.pool.scale.setScalar(1 + level * 0.07);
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
    const shadows = (o: THREE.Object3D) => {
      o.traverse((m) => {
        if (m instanceof THREE.Mesh && !(m.material instanceof THREE.MeshBasicMaterial)) m.castShadow = m.receiveShadow = true;
      });
      return o;
    };

    const flowers = gifts.flower.slice(0, caps.flower);
    for (let vi = 0; vi * FLOWERS_PER_VASE < flowers.length; vi++) {
      const [vx, vz] = VASE_SPOTS[vi % VASE_SPOTS.length]!;
      const pot = vase();
      pot.position.set(vx, SHELF_TOP, vz);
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
      this.items.add(shadows(pot));
    }

    const place = (kind: 'candle' | 'snack' | 'toy', make: (v: number, i: number) => THREE.Object3D) => {
      gifts[kind].slice(0, caps[kind]).forEach((v, i) => {
        const [x, z] = SPOTS[kind][i % SPOTS[kind].length]!;
        const o = shadows(make(v, i));
        o.position.set(x, SHELF_TOP, z);
        if (kind !== 'candle') o.rotation.y = i * 1.7 + 0.4;
        this.items.add(o);
        this.placed[kind].push(o);
      });
    };
    place('candle', (v) => candle(v));
    place('snack', snack);
    place('toy', toy);
    this.candleGlow = Math.min(this.placed.candle.length, 4) * S.candleLight;

    // 信一封叠一封地立着，靠在相框脚下的墙上，略微错开
    const n = Math.min(store.counts(pet).letter, caps.letter);
    const rise = LETTER_HALF * Math.sin(LETTER_LEAN);
    const out = LETTER_HALF * Math.cos(LETTER_LEAN);
    for (let i = 0; i < n; i++) {
      const o = shadows(letter());
      o.rotation.x = LETTER_LEAN;
      const holder = new THREE.Group();
      holder.add(o);
      holder.position.set(((i * 0.37) % 1 - 0.5) * 0.09, SHELF_TOP + rise, out + 0.004 + i * 0.008);
      holder.rotation.z = ((i * 0.61) % 1 - 0.5) * 0.16;
      this.letters.add(holder);
      this.placed.letter.push(holder);
    }
  }
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
