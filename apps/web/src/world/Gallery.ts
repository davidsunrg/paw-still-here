import * as THREE from 'three';
import type { Pet, Section } from '../data/pets';
import { store } from '../data/store';
import { LabelBatch, PhotoBatch, PlateBatch } from './Batches';
import { wallNo } from '../data/grid';
import { Instancer } from './Kit';
import { TRACE } from './gifts';
import type { SlotInfo, World } from './World';

/** 相框外沿的边长和照片边长的比：照片 0.70 时外沿 0.80 */
const FRAME_RATIO = 0.8 / 0.7;
/** 挂着边长 size 的照片的相框，外沿的边长 */
export function frameOuter(size: number) {
  return size * FRAME_RATIO;
}

/** 相框下面的小木架：突出墙面多少、板厚、相框底边到架面留多高放东西、前沿铭条多高 */
export const SHELF = {
  depth: 0.16,
  thickness: 0.03,
  headroom: 0.16,
  strip: 0.12,
};

/** 墙上的一格：照片和木架各在哪里 */
export interface ShellCell {
  section: Section;
  cell: number;
  rotY: number;
  /** 照片中心 */
  photoAt: THREE.Vector3;
  /** 木架架面的中心，心意摆在这上面 */
  ledge: THREE.Vector3;
  /** 木架的宽度，和相框外沿一样宽 */
  shelfW: number;
  frame: number;
  /** 这一格照片的边长 */
  size: number;
  /** 照片墙上的格号：1–96 */
  no: number;
}

export interface FloorContent {
  photos: PhotoBatch;
  labels: LabelBatch;
  slots: Map<string, SlotInfo>;
}

export interface Gallery {
  /** 换一层内容：只换照片、铭牌、痕迹和 slots，墙上的框架不动 */
  showFloor(floor: number, pets: Pet[]): FloorContent;
  /** 把这一套内容整个收起来（换到另一个空间时用，别让两套照片图集同时占着内存） */
  unload(): void;
  /** 这只宠物收到了新的礼物：更新它木架上的痕迹 */
  refresh(pet: Pet): void;
  /** 某一格换成了另一只宠物：把痕迹移到同一格 */
  refreshSlot(localSlot: number, pet: Pet): void;
}

/** 浅橡木画框：照片 0.70 时外 0.80、内 0.74、厚 0.02；所有照片共用一套几何，按照片边长缩放 */
let frameGeometryCache: THREE.ExtrudeGeometry | null = null;
function photoFrameGeometry() {
  if (frameGeometryCache) return frameGeometryCache;
  const outer = 0.4;
  const inner = 0.37;
  const shape = new THREE.Shape();
  shape.moveTo(-outer, -outer);
  shape.lineTo(outer, -outer);
  shape.lineTo(outer, outer);
  shape.lineTo(-outer, outer);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-inner, -inner);
  hole.lineTo(-inner, inner);
  hole.lineTo(inner, inner);
  hole.lineTo(inner, -inner);
  hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.02,
    bevelEnabled: true,
    bevelSize: 0.002,
    bevelThickness: 0.002,
    bevelSegments: 1,
  });
  geo.computeVertexNormals();
  frameGeometryCache = geo;
  return geo;
}
const FRAME_WOOD = 0xc9a06a;
const MAT_CREAM = 0xf2e9da;
const PLATE_DARK = 0x403126;
const matGeometry = new THREE.PlaneGeometry(1, 1);
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
/** 铭条上的字：256×64 的贴图，宽高比 4:1 */
const PLATE_ASPECT = 4;

/** 一套照片墙的内容层：照片、木架和铭条、架上的痕迹，按楼层换上 */
export function createGalleryContent(w: World, shellCells: ShellCell[]): Gallery {
  let active: {
    photos: PhotoBatch;
    labels: LabelBatch;
    plates: PlateBatch;
    frames?: THREE.InstancedMesh;
    mats?: THREE.InstancedMesh;
    shelves?: THREE.InstancedMesh;
    strips?: THREE.InstancedMesh;
    slots: Map<string, SlotInfo>;
    traces: Traces;
  } | null = null;

  const disposeActive = () => {
    if (!active) return;
    active.photos.dispose();
    active.labels.dispose();
    active.plates.dispose();
    for (const mesh of [active.frames, active.mats, active.shelves, active.strips]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      (mesh.material as THREE.Material).dispose();
    }
    active.traces.dispose();
    active = null;
  };

  return {
    showFloor(_floor: number, pets: Pet[]): FloorContent {
      disposeActive();
      const photos = new PhotoBatch();
      const labels = new LabelBatch();
      const plates = new PlateBatch();
      const frames = new Instancer(
        photoFrameGeometry(),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, emissive: 0x2a1a0e, emissiveIntensity: 0.35 }),
        false,
      );
      const mats = new Instancer(matGeometry, new THREE.MeshBasicMaterial({ color: 0xffffff }), false);
      const shelves = new Instancer(
        boxGeometry,
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, emissive: 0x2a1a0e, emissiveIntensity: 0.35 }),
        false,
      );
      const strips = new Instancer(boxGeometry, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), false);
      const slots = new Map<string, SlotInfo>();
      shellCells.forEach((shell, i) => {
        const pet = pets[i];
        if (!pet) return;
        const entry = photos.add(pet, shell.photoAt, shell.rotY, shell.size, shell.size);
        const nx = Math.sin(shell.rotY);
        const nz = Math.cos(shell.rotY);
        const px = shell.photoAt.x;
        const py = shell.photoAt.y;
        const pz = shell.photoAt.z;
        // 浅橡木框 + 奶油卡纸；框和木架只给有照片的格子，空格子的墙保持干净
        const k = shell.size / 0.7;
        frames.add(px - nx * 0.014, py, pz - nz * 0.014, k, k, 1, FRAME_WOOD, 1, shell.rotY);
        mats.add(px - nx * 0.008, py, pz - nz * 0.008, 0.76 * k, 0.76 * k, 1, MAT_CREAM, 1, shell.rotY);
        // 相框下的木架：架面中心在 ledge，从墙面突出 SHELF.depth
        const { ledge, shelfW } = shell;
        shelves.add(ledge.x, ledge.y - SHELF.thickness / 2, ledge.z, shelfW, SHELF.thickness, SHELF.depth, FRAME_WOOD, 1, shell.rotY);
        // 架子前沿的深色铭条：名字 + 年份 · 格号
        const code = wallNo(pet);
        const years = [pet.birthDate, pet.passedDate]
          .filter((d): d is string => !!d)
          .map((d) => d.slice(0, 4));
        const span = years.length === 2 ? (years[0] === years[1] ? years[0] : `${years[0]}–${years[1]}`) : (years[0] ?? '');
        const sub = [span, code].filter(Boolean).join(' · ');
        const stripY = ledge.y - SHELF.strip / 2;
        const front = SHELF.depth / 2;
        strips.add(ledge.x + nx * (front + 0.004), stripY, ledge.z + nz * (front + 0.004), shelfW, SHELF.strip, 0.008, PLATE_DARK, 1, shell.rotY);
        const textH = SHELF.strip;
        const textW = Math.min(shelfW, textH * PLATE_ASPECT);
        plates.add(pet.name, sub, new THREE.Vector3(ledge.x + nx * (front + 0.009), stripY, ledge.z + nz * (front + 0.009)), shell.rotY, textW, textH);
        slots.set(pet.id, { entry, ledge, shelfW, frame: shell.frame });
      });
      photos.build(w.scene);
      labels.build(w.scene);
      frames.build(w.scene);
      mats.build(w.scene);
      shelves.build(w.scene);
      strips.build(w.scene);
      plates.build(w.scene);
      const traces = buildTraces(w, pets, slots);
      active = {
        photos,
        labels,
        plates,
        frames: frames.mesh,
        mats: mats.mesh,
        shelves: shelves.mesh,
        strips: strips.mesh,
        slots,
        traces,
      };
      return { photos, labels, slots };
    },
    unload() {
      disposeActive();
    },
    refresh(pet: Pet) {
      active?.traces.refresh(pet);
    },
    refreshSlot(localSlot: number, pet: Pet) {
      active?.traces.refreshSlot(localSlot, pet);
    },
  };
}

interface Traces {
  refresh(pet: Pet): void;
  refreshSlot(localSlot: number, pet: Pet): void;
  dispose(): void;
}

/** 一格木架上最多摆几朵花、几支蜡烛：数量只决定摆不摆、摆几件，不往上堆 */
const MAX_FLOWERS = 3;
const MAX_CANDLES = 2;
/** 五类小件在架子上的位置，从左到右，按架宽的比例（架面中心是 0，左右沿是 ∓0.5） */
const ITEM_AT = { vase: -0.36, candle: [-0.2, -0.125], treat: 0.02, toy: 0.19, letter: 0.355 };
/** 瓶里花的数量 → 每一枝往左右歪多少（弧度） */
const FLOWER_FAN = [[], [0.06], [-0.24, 0.22], [-0.36, 0.02, 0.38]];
/** 三枝花各自的长度，和两支蜡烛各自的高度：错开一点才不呆板 */
const STEM_LEN = [0.05, 0.062, 0.054];
const CANDLE_H = [0.07, 0.048];

/**
 * 木架上的小件，从左到右：小花瓶（最多 3 朵，颜色取最近的花）、蜡烛（最多 2 支，带火苗）、零食、玩具、一封信。
 * 每只宠物在每个实例化网格里占固定的几个位置，没有的时候缩成零。
 * 位置都从架面中心 slot.ledge 沿墙面方向排开，间距按架宽 slot.shelfW 算；
 * 最高的花顶也低于相框底边（架面往上 SHELF.headroom），不挡照片。
 */
function buildTraces(w: World, pets: Array<Pet | undefined>, slots: Map<string, SlotInfo>): Traces {
  const ids = pets.map((pet) => pet?.id ?? '');
  const meshes: THREE.InstancedMesh[] = [];
  const make = (part: { geo: THREE.BufferGeometry; mat: THREE.Material }, per = 1) => {
    const mesh = new THREE.InstancedMesh(part.geo, part.mat, Math.max(1, ids.length) * per);
    mesh.frustumCulled = false;
    w.scene.add(mesh);
    meshes.push(mesh);
    return mesh;
  };
  const vases = make(TRACE.vase);
  const stems = make(TRACE.stem, MAX_FLOWERS);
  const blooms = make(TRACE.bloom, MAX_FLOWERS);
  const waxes = make(TRACE.wax, MAX_CANDLES);
  const flames = make(TRACE.flame, MAX_CANDLES);
  const treats = make(TRACE.treat);
  const toys = make(TRACE.toy);
  const letters = make(TRACE.letter);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const facing = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const base = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const lean = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const set = (mesh: THREE.InstancedMesh, i: number, show: boolean, rot: THREE.Quaternion, sx = 1, sy = sx, sz = sx) => {
    if (show) scale.set(sx, sy, sz);
    else scale.setScalar(0);
    mesh.setMatrixAt(i, m.compose(pos, rot, scale));
    mesh.instanceMatrix.needsUpdate = true;
  };

  const refresh = (pet: Pet) => {
    const i = ids.indexOf(pet.id);
    const slot = slots.get(pet.id);
    if (i < 0 || !slot) return;
    const { ledge, entry, shelfW } = slot;
    const counts = store.counts(pet);
    // 面向墙时左手是 -tangent；normal 朝离开墙的方向
    tangent.set(Math.cos(entry.rotY), 0, -Math.sin(entry.rotY));
    normal.set(Math.sin(entry.rotY), 0, Math.cos(entry.rotY));
    facing.setFromAxisAngle(UP, entry.rotY);
    /** 架面上的一点：along 是架宽的比例，out 是离架面中线往外多少 */
    const at = (along: number, out = 0) => pos.copy(ledge).addScaledVector(tangent, along * shelfW).addScaledVector(normal, out);

    // 小花瓶：有花才摆，瓶里插最近的几朵
    const recent = store.gifts(pet).flower.slice(-MAX_FLOWERS);
    const nFlowers = Math.min(MAX_FLOWERS, counts.flower);
    at(ITEM_AT.vase);
    set(vases, i, nFlowers > 0, facing);
    base.copy(pos).setY(ledge.y + TRACE.vase.mouth - 0.012);
    const fan = FLOWER_FAN[nFlowers]!;
    for (let k = 0; k < MAX_FLOWERS; k++) {
      const show = k < nFlowers;
      const len = STEM_LEN[k]!;
      lean.copy(UP).addScaledVector(tangent, Math.tan(fan[k] ?? 0)).addScaledVector(normal, k === 1 ? 0.12 : -0.05).normalize();
      q.setFromUnitVectors(UP, lean);
      pos.copy(base);
      set(stems, i * MAX_FLOWERS + k, show, q, 0.0035, len + 0.012, 0.0035);
      pos.copy(base).addScaledVector(lean, len + 0.012);
      set(blooms, i * MAX_FLOWERS + k, show, q, 0.021, 0.017, 0.021);
      const v = recent[recent.length - nFlowers + k] ?? k;
      blooms.setColorAt(i * MAX_FLOWERS + k, color.set(TRACE.bloomColors[v % TRACE.bloomColors.length]!));
    }
    if (blooms.instanceColor) blooms.instanceColor.needsUpdate = true;

    // 蜡烛：一支在前一支在后，高矮不同
    const nCandles = Math.min(MAX_CANDLES, counts.candle);
    for (let k = 0; k < MAX_CANDLES; k++) {
      const show = k < nCandles;
      const h = CANDLE_H[k]!;
      at(ITEM_AT.candle[k]!, k ? 0.03 : -0.01);
      set(waxes, i * MAX_CANDLES + k, show, facing, 0.0125, h, 0.0125);
      pos.y += h + 0.02;
      set(flames, i * MAX_CANDLES + k, show, facing, 0.008, 0.018, 0.008);
    }

    at(ITEM_AT.treat, 0.025);
    set(treats, i, counts.snack > 0, turn.setFromAxisAngle(UP, entry.rotY + 0.4));
    at(ITEM_AT.toy, 0.005);
    set(toys, i, counts.toy > 0, facing);
    // 信靠在墙上：底边离墙的距离正好让信顶挨着墙面
    at(ITEM_AT.letter, TRACE.letter.lean + 0.006 - SHELF.depth / 2);
    set(letters, i, counts.letter > 0, facing);
  };
  const refreshSlot = (localSlot: number, pet: Pet) => {
    ids[localSlot] = pet.id;
    refresh(pet);
  };
  for (const pet of pets) if (pet) refresh(pet);
  return {
    refresh,
    refreshSlot,
    dispose() {
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.dispose();
      }
      meshes.length = 0;
    },
  };
}
