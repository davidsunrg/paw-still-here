import * as THREE from 'three';
import { FLOOR_CAPACITY, slotToPlacement } from '@paw/shared';
import { CONFIG } from '../config';
import { PETS, petById, replaceSlotPet, type Pet } from '../data/pets';
import { STR } from '../i18n';
import { LabelBatch, PhotoBatch, type PhotoEntry } from './Batches';
import { buildBonfire, type Bonfire } from './Bonfire';
import { buildGateEntrance } from './Cave';
import { CaveRide } from './CaveRide';
import { buildCinema, type Cinema } from './Cinema';
import { buildLanternTerrace } from './LanternTerrace';
import { type Gallery } from './Gallery';
import { tickFlames } from './gifts';
import { buildHall } from './Hall';
import { buildShortGallery } from './ShortWalls';
import { buildUpper } from './Upper';
import type { FloorMapHandle } from './FloorMap';
import { Kit } from './Kit';
import { buildOutdoor } from './Outdoor';
import { buildRiver, type River } from './River';
import { MOON_DIR, Sky } from './Sky';
import { StarMap } from './StarMap';
import { Shrine } from './Shrine';
import type { Tree } from './Tree';

export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** 高到足以挡住视线（墙） */
  tall: boolean;
}

export interface Interactable {
  object: THREE.Object3D;
  label: string;
  onClick: () => void;
}

/** 一只宠物在照片墙上的那一格 */
export interface SlotInfo {
  /** 它的相框 */
  entry: PhotoEntry;
  /** 相框下面小石台的台面中心 */
  ledge: THREE.Vector3;
  /** 相框的颜色 */
  frame: number;
}

/** 一个可以坐下的位置（沙发、长椅、树桩凳），模拟访客会走过来坐一会儿 */
export interface Seat {
  x: number;
  z: number;
  /** 坐面的高度 */
  top: number;
  /** 坐下后面朝的方向（和小人朝向的约定一致） */
  facing: number;
  /** 走到这里再坐下 */
  approach: { x: number; z: number };
  /** 座位排得很密时（影厅）：这一排前面的窄道通到哪几条过道（过道的 x）。要先沿过道走到这一排，再拐进来 */
  aisles?: number[];
  /** 模拟访客只坐 fire / hall 的座位；cinema 和 upper 留给自己 */
  zone: 'fire' | 'hall' | 'cinema' | 'upper';
}

/** 一盏登记过的灯。位置和亮度可以随时改 */
export interface Lamp {
  pos: THREE.Vector3;
  intensity: number;
  distance: number;
  color: THREE.Color;
  /** 到玩家或独立场景中心的水平距离（减去 reach），每帧更新 */
  d: number;
  /** 这盏灯比别的灯多远还亮着（大山洞里照远处洞壁的灯）。不写就是 0 */
  reach?: number;
}

type Updater = (dt: number, t: number, player: THREE.Vector3) => void;

export class World {
  readonly kit = new Kit();
  photos!: PhotoBatch;
  labels!: LabelBatch;
  readonly colliders: Collider[] = [];
  readonly interactables: Interactable[] = [];
  readonly updaters: Updater[] = [];
  slots = new Map<string, SlotInfo>();
  starMap!: StarMap;
  activeFloor = 1;
  /** 一层大厅的总览图 */
  floorMap?: FloorMapHandle;
  /** 楼上那份总览图 */
  upperMap?: FloorMapHandle;
  readonly seats: Seat[] = [];
  readonly uTime = { value: 0 };
  /** 由 main 注入：点击纪念树 / 接待台 / 影厅入口 / 河的洞口 / 沙发时触发；sit 收到的是这张沙发上的座位 */
  hooks = { tree: () => {}, reception: () => {}, river: () => {}, fire: () => {}, lantern: () => {}, cinema: () => {}, cave: () => {}, gate: () => {}, board: (_seat: number) => {}, sit: (_seats: Seat[]) => {} };
  /** 访客脚下的地面高度：桥面高出地面，影厅里的座位一排比一排高 */
  heightAt: (x: number, z: number) => number = () => 0;
  river!: River;
  bonfire!: Bonfire;
  shrine!: Shrine;
  /** 一层的照片墙 */
  gallery!: Gallery;
  /** 二层及以上另建的一处空间；还没搭好之前是空的 */
  upperGallery?: Gallery;
  cinema!: Cinema;
  trees: Tree[] = [];
  ride!: CaveRide;

  private lamps: Lamp[] = [];
  private pool: THREE.PointLight[] = [];

  sky!: Sky;
  moonLight!: THREE.DirectionalLight;
  private skyLight!: THREE.HemisphereLight;

  constructor(readonly scene: THREE.Scene, readonly renderer: THREE.WebGLRenderer) {}

  /** 分步搭建，每一步之间可以刷新加载进度 */
  steps(): Array<[keyof typeof STR.loadingSteps, () => void]> {
    return [
      ['sky', () => this.buildLights()],
      ['outdoor', () => buildOutdoor(this)],
      ['river', () => (this.river = buildRiver(this))],
      ['fire', () => (this.bonfire = buildBonfire(this))],
      ['lantern', () => buildLanternTerrace(this)],
      ['hall', () => buildHall(this)],
      ['gallery', () => (this.gallery = buildShortGallery(this, { x: 0, z: 0 }, 'hall'))],
      ['upper', () => {
        this.upperGallery = buildUpper(this);
        this.showFloor(1);
      }],
      ['shrine', () => (this.shrine = new Shrine(this))],
      ['cinema', () => (this.cinema = buildCinema(this))],
      ['cave', () => {
        buildGateEntrance(this);
        this.ride = new CaveRide(this);
      }],
      ['finish', () => this.finish()],
    ];
  }

  private buildLights() {
    const { scene } = this;
    scene.background = new THREE.Color(CONFIG.colors.fog);
    scene.fog = new THREE.FogExp2(CONFIG.colors.fog, 0.011);
    this.sky = new Sky(scene);
    this.starMap = new StarMap(scene);

    this.skyLight = new THREE.HemisphereLight(0x5568b8, 0x1a1626, 1.5);
    scene.add(this.skyLight);

    const moon = new THREE.DirectionalLight(0x9fb6ff, 1.6);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const cam = moon.shadow.camera;
    cam.left = cam.bottom = -30;
    cam.right = cam.top = 30;
    cam.near = 1;
    cam.far = 160;
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.06;
    scene.add(moon, moon.target);
    this.moonLight = moon;
  }

  private finish() {
    for (let i = 0; i < CONFIG.lights.pool; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 1.8);
      this.scene.add(l);
      this.pool.push(l);
    }
    this.kit.build(this.scene);
  }

  /** 换楼层：一层用大厅那一套，二层及以上用另建的楼上空间；只换照片、铭牌、痕迹和 slots */
  showFloor(floor: number) {
    const offset = (floor - 1) * FLOOR_CAPACITY;
    const pets = PETS.slice(offset, offset + FLOOR_CAPACITY);
    this.activeFloor = floor;
    const next = floor === 1 ? this.gallery : this.upperGallery;
    const other = floor === 1 ? this.upperGallery : this.gallery;
    if (!next) return;
    // 两个空间不会同时看到，把不用的那一套照片图集收起来，省内存
    other?.unload();
    const content = next.showFloor(floor, pets);
    this.photos = content.photos;
    this.labels = content.labels;
    this.slots = content.slots;
    this.starMap?.update(pets, this.slots);
    this.floorMap?.setFloor(floor);
    this.upperMap?.setFloor(floor);
  }

  /** 当前楼层某个 slot 的照片墙格子（用于跨层搜索/分享） */
  entryOfSlot(slot: number): PhotoEntry | null {
    const pet = PETS[slot];
    return pet ? this.slots.get(pet.id)?.entry ?? null : null;
  }

  /** 刚创建/编辑完：把某一格换成新宠物，照片、铭牌和石台痕迹原地更新 */
  replacePetAtSlot(slot: number, pet: Pet): PhotoEntry | null {
    const local = slot - (this.activeFloor - 1) * FLOOR_CAPACITY;
    const old = PETS[slot];
    const info = old ? this.slots.get(old.id) : undefined;
    if (local < 0 || local >= FLOOR_CAPACITY || !old || !info) return null;
    this.photos.replace(local, old.id, pet);
    const { cell } = slotToPlacement(slot);
    const years = pet.passedDate ? ` · ${pet.passedDate.slice(0, 4)}` : '';
    this.labels.update(local, `${pet.name}${years}`, String(cell), false);
    info.entry.pet = pet;
    this.slots.delete(old.id);
    this.slots.set(pet.id, info);
    replaceSlotPet(slot, pet);
    this.space.refreshSlot(local, pet);
    this.starMap?.update(this.floorPets(), this.slots);
    return info.entry;
  }

  /** 当前楼层那一套照片墙 */
  private get space(): Gallery {
    return this.activeFloor === 1 ? this.gallery : (this.upperGallery ?? this.gallery);
  }

  /** 再种一棵纪念树（一层一棵，楼上那处空间也有自己的一棵） */
  addTree(tree: Tree) {
    this.trees.push(tree);
  }

  /** 自己写的信在树上挂了几块木牌；两棵树上都挂 */
  setOwnLetters(n: number) {
    for (const tree of this.trees) tree.setOwn(n);
  }

  /** 最近一周的河灯数：河面的灯潮 */
  setRiverTide(week: number) {
    this.river?.setTide(week);
  }

  /** 这一层某只宠物的石台上有了新礼物：更新它脚下的痕迹和上面的星 */
  refreshPet(pet: Pet) {
    this.space.refresh(pet);
    this.starMap?.update(this.floorPets(), this.slots);
  }

  /** 这一层现在装着的宠物（和 PETS 的切法是同一段） */
  private floorPets(): Array<Pet | undefined> {
    const offset = (this.activeFloor - 1) * FLOOR_CAPACITY;
    return PETS.slice(offset, offset + FLOOR_CAPACITY);
  }

  /** 删掉当前层的宠物：那一格回到空相框；删了东西才返回 true */
  removePetAtSlot(slot: number): boolean {
    const pet = PETS[slot];
    if (!pet) return false;
    const local = slot - (this.activeFloor - 1) * FLOOR_CAPACITY;
    if (local < 0 || local >= FLOOR_CAPACITY) return false;
    delete PETS[slot];
    petById.delete(pet.id);
    this.showFloor(this.activeFloor);
    return true;
  }

  /** 往当前层的空格子里放一只新宠物：这一层的内容整个换一遍 */
  fillPetAtSlot(slot: number, pet: Pet): PhotoEntry | null {
    const local = slot - (this.activeFloor - 1) * FLOOR_CAPACITY;
    if (local < 0 || local >= FLOOR_CAPACITY) return null;
    replaceSlotPet(slot, pet);
    this.showFloor(this.activeFloor);
    return this.slots.get(pet.id)?.entry ?? null;
  }

  // ---------- 搭建时用到的小工具 ----------

  collide(cx: number, cz: number, sx: number, sz: number, tall = false) {
    this.colliders.push({ minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2, tall });
  }

  /**
   * 登记一盏暖光灯。场景里的灯很多，真正参与渲染的只有离玩家最近的几盏：
   * 固定数量的 PointLight 每帧被分配给最近的灯位，远处的灯在被换下之前已经淡出到 0。
   */
  pointLight(x: number, y: number, z: number, intensity: number, distance = 22, color = CONFIG.colors.warm): Lamp {
    const lamp: Lamp = { pos: new THREE.Vector3(x, y, z), intensity, distance, color: new THREE.Color(color), d: 0 };
    this.lamps.push(lamp);
    return lamp;
  }

  /**
   * 夜空给场景的底光（天光和月光）有多亮：1 是室外平时的样子。
   * 山洞里调得很暗，只剩洞里自己的灯；出洞时再亮回来。
   */
  setAmbience(k: number) {
    this.skyLight.intensity = 1.5 * k;
    this.moonLight.intensity = 1.6 * k;
  }

  /** 同时点亮的灯的数量（低画质时减少） */
  setLightBudget(n: number) {
    this.pool.forEach((l, i) => (l.visible = i < n));
  }

  private updateLights(p: THREE.Vector3) {
    const { fadeStart, fadeEnd } = CONFIG.lights;
    for (const l of this.lamps) l.d = Math.hypot(l.pos.x - p.x, l.pos.z - p.z) - (l.reach ?? 0);
    this.lamps.sort((a, b) => a.d - b.d);
    this.pool.forEach((light, i) => {
      const lamp = this.lamps[i];
      if (!lamp || !light.visible) {
        light.intensity = 0;
        return;
      }
      light.position.copy(lamp.pos);
      light.color.copy(lamp.color);
      light.distance = lamp.distance;
      light.intensity = lamp.intensity * (1 - THREE.MathUtils.smoothstep(lamp.d, fadeStart, fadeEnd));
    });
  }

  /** 登记一个座位：(x, z) 是坐的位置，(fx, fz) 是座位正面的方向，访客从正面走过来坐下 */
  seat(zone: Seat['zone'], x: number, z: number, top: number, fx: number, fz: number, approach = 0.85, aisles?: number[]) {
    const facing = Math.atan2(-fx, -fz);
    this.seats.push({ x, z, top, facing, zone, aisles, approach: { x: x + fx * approach, z: z + fz * approach } });
  }

  interact(object: THREE.Object3D, label: string, onClick: () => void) {
    this.interactables.push({ object, label, onClick });
  }

  /** 不可见但可点击的方块，用来给一组积木加上交互 */
  proxy(x: number, y: number, z: number, sx: number, sy: number, sz: number, label: string, onClick: () => void) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz));
    m.position.set(x, y, z);
    m.visible = false;
    this.scene.add(m);
    this.interact(m, label, onClick);
  }

  /** who 是小人的位置：月光阴影范围、点亮哪几盏灯都跟着它走 */
  update(dt: number, t: number, camera: THREE.Camera, who: THREE.Vector3, pixelRatio: number) {
    this.uTime.value = t;
    this.kit.update(t);
    tickFlames(t);
    this.sky.update(dt, t, camera, pixelRatio);
    const fov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov);
    this.starMap?.tick(t, this.renderer.domElement.height / (2 * Math.tan(fov / 2)));
    const px = Math.round(who.x);
    const pz = Math.round(who.z);
    this.moonLight.target.position.set(px, 0, pz);
    this.moonLight.position.set(px, 0, pz).addScaledVector(MOON_DIR, 80);
    this.updateLights(who);
    this.photos?.stream(who);
    for (const u of this.updaters) u(dt, t, who);
  }
}
