import type { PetDto } from '@paw/shared';
import { prepareApp } from './api/bootstrap';
import { ApiError, apiFetch } from './api/client';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CONFIG } from './config';
import { findPetByLink, petById, PETS, replaceSlotPet } from './data/pets';
import { petFromDto } from './data/pets-api';
import { linkToken, petPath } from './data/share-link';
import { prefs, store } from './data/store';
import { tributes } from './data/tributes';
import { applyLocaleStyle, applyStaticText, STR } from './i18n';
import { AudioSystem } from './systems/AudioSystem';
import { Guide } from './systems/Guide';
import { Interaction } from './systems/Interaction';
import { Marker } from './systems/Marker';
import { Player } from './systems/Player';
import { SimulatedVisitors } from './systems/SimulatedVisitors';
import { Crowd } from './systems/Visitors';
import { UI } from './ui/UI';
import './ui/style.css';
import './ui/memorial-editor.css';
import type { PhotoEntry } from './world/Batches';
import { AvatarBatch, defaultPose } from './world/Avatar';
import { pathX } from './world/Outdoor';
import { FIRE_SPOT } from './world/Bonfire';
import { CAVE_BACK, GATE_BACK, inCaveDoor, inGateDoor } from './world/Cave';
import { CINEMA_BACK, CINEMA_ROOM, CINEMA_SPAWN, inCinemaDoor, inCinemaExit } from './world/Cinema';
import { UPPER, UPPER_ROOM, UPPER_SPAWN } from './world/Upper';
import { LANTERN_LAUNCH, LANTERN_SPOT } from './world/LanternTerrace';
import { DOCK_SPOT, routeToDock } from './world/River';
import { World } from './world/World';

// 先把加载页和静态界面铺成当前语言，再去连 API，慢的时候也不会先闪一眼英文
applyLocaleStyle();
applyStaticText();

const bootstrap = await prepareApp();

const canvas = document.getElementById('scene') as HTMLCanvasElement;

// ---------- 渲染器 ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 900);

const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 }),
);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
// 只有亮度超过 1 的自发光物体（灯、烛火、孔明灯）会产生辉光
composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.62, 0.7, 1.0));
composer.addPass(new OutputPass());

// ---------- 世界、玩家与各系统 ----------
const world = new World(scene, renderer);
const player = new Player(camera, canvas, world.colliders);
const audio = new AudioSystem();
const guide = new Guide(scene);
const marker = new Marker(scene);
const avatar = new AvatarBatch(scene, 1);
const pose = defaultPose(CONFIG.player.color);
let interaction: Interaction | null = null;
let crowd: Crowd | null = null;
let entered = false;
let blocked = false;
let quality: 'high' | 'low' = 'high';
/** 地址里带着某只宠物（?pet=编号）：按下入口按钮后直接去它的 slot */
let arrival: number | null = null;

const ui = new UI({
  memorialApiEnabled: bootstrap.apiOnline && bootstrap.currentUserId !== null,
  onMemorialSaved: async (dto, mode) => {
    const pet = petFromDto(dto);
    tributes.seed([dto]);
    if (pet.floor === world.activeFloor) {
      let entry = world.replacePetAtSlot(dto.slot, pet);
      if (!entry) {
        // 第二层以上的空格子：这一层的内容整个换一遍，再把新相框接上
        entry = world.fillPetAtSlot(dto.slot, pet);
        if (entry) interaction?.refreshTargets();
      }
      if (entry) {
        syncFloorUi();
        if (mode === 'edit') {
          if (world.shrine.isOpen) {
            world.shrine.refreshPet();
            ui.openDetail(pet);
          } else {
            visit(entry, () => ui.toast(STR.memorialUpdated));
          }
          return;
        }
        if (world.shrine.isOpen) ui.closeDetail();
        visit(entry, () => ui.openShare(pet, true));
        return;
      }
    }
    // 新宠物落在另一层：先更新数据，再在淡入淡出里换层
    replaceSlotPet(dto.slot, pet);
    syncFloorUi();
    visitSlot(dto.slot, () => ui.openShare(pet, true));
  },
  onMemorialDeleted: (slot) => {
    if (world.removePetAtSlot(slot)) interaction?.refreshTargets();
    syncFloorUi();
  },
  onFloor(floor) {
    switchFloor(floor);
  },
  onEnter() {
    entered = true;
    void audio.start().then(() => audio.setMuted(false));
    // 从某只宠物的链接进来的：直接去它那里
    const slot = arrival;
    arrival = null;
    if (slot !== null) visitSlot(slot);
  },
  onTeleport(target) {
    guide.clear();
    travel(() => {
      leaveUpper();
      if (target === 'gate') player.teleport(pathX(CONFIG.player.spawnZ), CONFIG.player.spawnZ, 0);
      else if (target === 'river') toDock();
      else if (target === 'fire') toFire();
      else if (target === 'lantern') toLantern();
      else player.teleport(0, -2.2, 0);
    });
  },
  onLantern(text, pet) {
    // 孔明灯从平台的桌面上方升起；服务器收下之后才真的升空
    store.addLantern(pet).then(
      () => {
        world.sky.launch(LANTERN_LAUNCH.clone(), text, sparkTint ?? undefined);
        if (pet) world.refreshPet(pet);
        audio.chime(true);
        ui.toast(STR.lanternToast);
        void refreshHall();
        void refreshSparks();
      },
      riteError,
    );
  },
  onToggleSound() {
    audio.setMuted(!audio.muted);
    return audio.muted;
  },
  onToggleQuality() {
    quality = quality === 'high' ? 'low' : 'high';
    applyQuality();
    return quality;
  },
  onToggleSolo() {
    prefs.solo = !prefs.solo;
    if (crowd) crowd.hidden = prefs.solo;
    world.ride.solo = prefs.solo;
    return prefs.solo;
  },
  onDetailClosed() {
    // 画面暗一下再回到大厅；收起角落的事在 transition 里做
    transition(() => {});
  },
  onTributesChanged(pet) {
    world.refreshPet(pet);
    world.setOwnLetters(store.ownLetters());
    if (world.shrine.entry?.pet === pet) world.shrine.refresh();
  },
  onCapture() {
    // 现画一帧：平时画完这一帧缓冲区就清掉了，要趁这一刻交出去
    if (quality === 'high') composer.render(0);
    else renderer.render(renderPass.scene, camera);
    return renderer.domElement;
  },
  onOffering(pet, kind) {
    world.shrine.drop(kind);
    world.refreshPet(pet);
    audio.chime(kind === 'candle');
    void refreshSparks();
  },
  onSocial: () => void refreshSparks(),
  onMenu: () => void refreshSparks(),
  onRite(kind, pet) {
    // 在它的纪念角前选择为它放河灯 / 烧信：直接来到码头 / 篝火旁，宠物已经选好
    ui.closeAll();
    guide.clear();
    travel(kind === 'river' ? toDock : toFire);
    ui.openRite(kind, pet);
  },
  onBurnLetter(pet) {
    store.addRite('fire', pet).then(
      () => {
        // 信从小人手里飞向火堆
        world.bonfire.burn(inFront(0.35, 1.0));
        world.refreshPet(pet);
        audio.chime(false);
        ui.toast(STR.fireToast(pet.name));
        void refreshHall();
        void refreshSparks();
      },
      riteError,
    );
  },
  onRiverLantern(pet) {
    store.addRite('river', pet).then(
      () => {
        // 坐在船上放的：灯从船边落到水面上；其它时候从码头放
        if (!(inRide && world.ride.float(pet?.name ?? ''))) world.river.launch(pet?.name ?? '', sparkTint ?? undefined);
        if (pet) world.refreshPet(pet);
        audio.chime(true);
        ui.toast(pet ? STR.riverToast(pet.name) : STR.riverToastPlain);
        void refreshHall();
        void refreshSparks();
      },
      riteError,
    );
  },
  onLetter(pet, here) {
    // 写了一封信：树上多一块自己的木牌；写给某一只的，它相框下面的数字跟着变，正开着它的纪念角时信落在台面上
    world.setOwnLetters(store.ownLetters());
    void refreshSparks();
    if (pet) world.refreshPet(pet);
    if (here) world.shrine.drop('letter');
    audio.chime(false);
  },
  onGoto(pet) {
    ui.closeAll();
    guide.clear();
    visitSlot(pet.slot);
  },
  onRideLantern() {
    if (inRide && player.riding) ui.openRite('river');
  },
  onRideLeave() {
    if (inRide) leaveRide();
  },
  onBlockingChange(b) {
    blocked = b;
    player.enabled = !b;
    if (b) clearHover();
  },
});

world.hooks.tree = () => ui.openLetters();
world.hooks.reception = () => ui.openReception();
world.hooks.river = () => ui.openRite('river');
world.hooks.fire = () => ui.openRite('fire');
world.hooks.lantern = () => ui.openLantern();
world.hooks.cinema = () => enterCinema();
world.hooks.cave = () => enterRide('lobby');
world.hooks.gate = () => enterRide('gate');
world.hooks.board = (seat) => boardBoat(seat);
world.hooks.sit = (seats) => {
  // 坐到这张沙发上离自己近的那一边
  const d = (s: { x: number; z: number }) => Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
  const seat = [...seats].sort((a, b) => d(a) - d(b))[0];
  if (!seat) return;
  const go = () => sitDown({ x: seat.x, z: seat.z, facing: seat.facing, yaw: seat.facing, lift: seat.top - CONFIG.player.sitHip, exit: seat.approach });
  const { approach, aisles } = seat;
  // 已经在这一排前面的窄道里，或者座位前面是空地：直接走过去
  if (!aisles || Math.abs(player.pos.z - approach.z) < 0.3) return go();
  // 影厅里一排排座位挡着：先横着走到近的那条过道，沿过道走到这一排，再拐进去
  const ax = [...aisles].sort((a, b) => Math.abs(a - player.pos.x) + Math.abs(a - approach.x) - Math.abs(b - player.pos.x) - Math.abs(b - approach.x))[0];
  player.walkTo(ax, player.pos.z, 0.2, () => player.walkTo(ax, approach.z, 0.2, go));
};

/** 小人面前 dist 米、离地 y 米的位置 */
function inFront(dist: number, y: number) {
  return player.forward().multiplyScalar(dist).add(player.pos).setY(player.pos.y + y);
}

/** 小人站到码头上，面向河面；镜头在它身后斜上方 */
function toDock() {
  seen.river = true;
  player.teleport(DOCK_SPOT.x, DOCK_SPOT.z, DOCK_SPOT.yaw, DOCK_SPOT.pitch, DOCK_SPOT.facing);
}

/** 小人站到篝火旁，面向火堆 */
function toFire() {
  seen.fire = true;
  player.teleport(FIRE_SPOT.x, FIRE_SPOT.z, FIRE_SPOT.yaw, FIRE_SPOT.pitch, FIRE_SPOT.facing);
}

/** 小人站到孔明灯平台的桌前，面向桌子 */
function toLantern() {
  seen.lantern = true;
  player.teleport(LANTERN_SPOT.x, LANTERN_SPOT.z, LANTERN_SPOT.yaw, LANTERN_SPOT.pitch, LANTERN_SPOT.facing);
}

/** 第一次沿步道走近室外的纪念地点时，用一行小字和地上的光点告诉访客这里可以做什么 */
const seen = { river: false, fire: false, lantern: false };
/** 上一条提示是什么时候出的。篝火和孔明灯平台隔着步道相对，两条提示错开，不互相盖掉 */
let hintedAt = -Infinity;
const HINT_GAP = 8;
function updateDiscovery() {
  if (!entered || blocked) return;
  const now = clock.elapsedTime;
  if (now - hintedAt < HINT_GAP) return;
  const near = (spot: { x: number; z: number }, r: number) => Math.hypot(player.pos.x - spot.x, player.pos.z - spot.z) < r;
  const here = () => new THREE.Vector3(player.pos.x, 0, player.pos.z);
  if (!seen.river && near(DOCK_SPOT, 9)) {
    seen.river = true;
    ui.whisper(STR.riverHint);
    if (!guide.active) guide.show(routeToDock(player.pos), () => {});
  } else if (!seen.fire && near(FIRE_SPOT, 7)) {
    seen.fire = true;
    ui.whisper(STR.fireHint);
    if (!guide.active) guide.show([here(), new THREE.Vector3(FIRE_SPOT.x, 0, FIRE_SPOT.z)], () => {});
  } else if (!seen.lantern && near(LANTERN_SPOT, 7)) {
    seen.lantern = true;
    ui.whisper(STR.lanternHint);
    if (!guide.active) guide.show([here(), new THREE.Vector3(LANTERN_SPOT.x, 0, LANTERN_SPOT.z)], () => {});
  } else return;
  hintedAt = now;
}

// ---------- 单宠物视角 ----------
let selfShow = 1;
/** 镜头站在小屋门口：按背墙需要的取景距离计算，再换算成离房间中心多远 */
function shrineDistance() {
  const { d, frame } = CONFIG.cabinet;
  const t = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const aspect = window.innerWidth / window.innerHeight;
  const portrait = aspect < 0.75;
  const fill = portrait ? frame.mobile.fill : frame.fill;
  // 竖屏只保证柜身和大部分柜门在画面里
  const w = portrait ? frame.w * frame.mobile.width : frame.w;
  const byHeight = frame.h / fill[1] / t;
  const byWidth = w / fill[0] / (t * aspect);
  return Math.max(byHeight, byWidth) + d / 2;
}

/** 画面暗着的时候：布置成这只宠物的角落，镜头直接切到它正前方，小人和其他访客藏起来 */
function showPet(entry: PhotoEntry) {
  ui.openDetail(entry.pet);
  world.shrine.open(entry);
  renderPass.scene = world.shrine.scene;
  player.refocus(world.shrine.center, world.shrine.normal, shrineDistance(), (x, z) => world.shrine.inside(x, z));
  player.snapFocus();
  selfShow = 0;
  if (crowd) {
    crowd.away = true;
    crowd.snap();
  }
  interaction?.setHighlight(null);
  clearHover();
  marker.hide();
}

/** 画面暗着的时候：收起它的角落，镜头回到小人身后 */
function leavePet() {
  player.release();
  player.snapFocus();
  world.shrine.close();
  renderPass.scene = scene;
  selfShow = 1;
  if (crowd) {
    crowd.away = false;
    crowd.snap();
  }
}

/** 进入单宠物视角：画面暗一下，再亮起来就是它的角落 */
function openPet(entry: PhotoEntry) {
  transition(() => showPet(entry));
}

/** 去看这只宠物：先来到照片墙上它的相框前，再由访客点相框走进客厅 */
function visit(entry: PhotoEntry, then?: () => void) {
  const { center, normal } = entry;
  const { name } = entry.pet;
  transition(() => {
    if (inCinema) exitCinema();
    if (inRide) exitRide();
    player.teleport(center.x + normal.x * 1.5, center.z + normal.z * 1.5, Math.atan2(normal.x, normal.z));
    // 相框亮一下、说一句，让访客知道接下来点照片就能进去
    interaction?.setHighlight(entry);
    ui.toast(STR.photoVisitHint(name));
    then?.();
  });
}

// ---------- 换地方 ----------
/** 画面正在暗下去：暗到底的那一刻要做的事。期间又有新的去向时，以最后一个为准 */
let pending: (() => void) | null = null;

/** 画面暗下去，在最暗的时候执行 mid（换地方），再亮起来 */
function transition(mid: () => void) {
  const busy = pending !== null;
  pending = mid;
  if (busy) return;
  ui.veil(true);
  window.setTimeout(() => {
    const run = pending!;
    pending = null;
    // 单宠物视角已经关掉了、它的角落还摆着：趁画面暗着收起来
    if (world.shrine.isOpen && !ui.detailOpen) leavePet();
    run();
    ui.veil(false);
  }, CONFIG.fade * 1000);
}

// ---------- 楼层：共享 3D 空间，只换内容层 ----------
/** 已经有真实宠物的最高楼层；至少包含默认开放的层和当前层 */
function maxFloor() {
  let max = Math.max(CONFIG.openFloors, world.activeFloor);
  for (const pet of PETS) if (pet?.isReal && pet.floor > max) max = pet.floor;
  return max;
}

function syncFloorUi() {
  ui.setFloors(maxFloor(), world.activeFloor);
}

/** 回到一层（底部导航去室外的入口、坐船回来时用）：楼上那处空间先收起来 */
function leaveUpper() {
  if (world.activeFloor === 1) return;
  world.showFloor(1);
  player.room = null;
  player.resetNavigation();
  interaction?.refreshTargets();
  syncFloorUi();
}

/** 一层和楼上建在两个地方：换空间时把人挪过去；同一处空间里换楼层只换内容 */
function moveToSpace(floor: number, from: number) {
  const upstairs = (f: number) => f > 1;
  if (upstairs(floor) === upstairs(from)) return;
  if (upstairs(floor)) {
    player.room = UPPER_ROOM;
    player.teleport(UPPER_SPAWN.x, UPPER_SPAWN.z, UPPER_SPAWN.yaw);
  } else {
    // 回一层：站到大厅里同样的位置，大门那面墙前留一点余地
    player.room = null;
    const z = Math.min(-1.4, player.pos.z - UPPER.z);
    player.teleport(player.pos.x - UPPER.x, z, player.yaw);
  }
  player.resetNavigation();
}

/** 在淡入淡出里换一层内容；一层和楼上各是一处空间，换空间时也把人挪过去 */
function switchFloor(floor: number) {
  if (floor === world.activeFloor || pending || ui.detailOpen) return;
  transition(() => {
    if (inCinema) exitCinema();
    if (inRide) exitRide();
    const from = world.activeFloor;
    world.showFloor(floor);
    moveToSpace(floor, from);
    interaction?.refreshTargets();
    syncFloorUi();
    marker.hide();
    guide.clear();
    clearHover();
  });
}

/** 按全局 slot 去看某只宠物：必要时先换层，再走到它的相框前 */
function visitSlot(slot: number, then?: () => void) {
  const pet = PETS[slot];
  if (!pet) return;
  const floor = pet.floor;
  transition(() => {
    if (inCinema) exitCinema();
    if (inRide) exitRide();
    if (floor !== world.activeFloor) {
      const from = world.activeFloor;
      world.showFloor(floor);
      moveToSpace(floor, from);
      interaction?.refreshTargets();
      syncFloorUi();
    }
    const entry = world.entryOfSlot(slot);
    if (!entry) return;
    const { center, normal } = entry;
    player.teleport(center.x + normal.x * 1.5, center.z + normal.z * 1.5, Math.atan2(normal.x, normal.z));
    interaction?.setHighlight(entry);
    ui.toast(STR.photoVisitHint(entry.pet.name));
    marker.hide();
    guide.clear();
    clearHover();
    then?.();
  });
}

// ---------- 进出影厅 ----------
let inCinema = false;

/** 离开影厅：回到大厅里的入口前 */
function exitCinema() {
  inCinema = false;
  player.room = null;
  player.teleport(CINEMA_BACK.x, CINEMA_BACK.z, CINEMA_BACK.yaw);
}

/** 走进影厅：画面暗下去，再亮起来时站在放映厅后门口的平台上，面向银幕 */
function enterCinema() {
  if (inCinema) return;
  marker.hide();
  transition(() => {
    inCinema = true;
    player.room = CINEMA_ROOM;
    player.teleport(CINEMA_SPAWN.x, CINEMA_SPAWN.z, CINEMA_SPAWN.yaw, CINEMA_SPAWN.pitch, CINEMA_SPAWN.facing);
    // 平台比地面高，直接站上去，不让小人从地面升上来
    player.pos.y = player.ground;
  });
}

function leaveCinema() {
  transition(() => {
    if (inCinema) exitCinema();
  });
}

// ---------- 思念之河：下到码头，坐船穿过山洞 ----------
/** 是否在河边（在石台、石阶、码头上走，或者坐在船上） */
let inRide = false;
/** 现在在哪一头：洞里通往大厅的码头，还是洞口外通往大门的码头。中途下船、走回头路都回到这一头的入口前 */
let rideSide: 'lobby' | 'gate' = 'lobby';
/** 这一趟开船提示是否已经出过（坐下不等开船也会先锁在船上） */
let rideSailHinted = false;

/** 站到这一头的码头上面的石台上 */
function standAt(side: 'lobby' | 'gate') {
  const { ride } = world;
  const st = side === 'lobby' ? ride.inner : ride.outer;
  rideSide = side;
  player.room = st.room;
  world.setAmbience(ride.ambienceOn(side));
  return st;
}

/** 走进山洞（或者洞口外的码头）：画面暗下去，再亮起来时站在高处的石台上，下面是码头 */
function enterRide(side: 'lobby' | 'gate') {
  if (inRide) return;
  marker.hide();
  guide.clear();
  transition(() => {
    if (inCinema) exitCinema();
    inRide = true;
    rideSailHinted = false;
    world.ride.solo = prefs.solo;
    world.ride.start();
    const { spawn } = standAt(side);
    player.teleport(spawn.x, spawn.z, spawn.yaw, spawn.pitch);
    // 石台比水面高，直接站上去，不让小人从水面升上来
    player.pos.y = player.ground;
    ui.whisper(STR.caveArrive);
  });
}

/** 离开河边（之后去哪里由调用的地方决定） */
function exitRide() {
  inRide = false;
  world.ride.stop();
  world.setAmbience(1);
  player.room = null;
  stopRiding();
}

/** 不再跟着船走（下船了，或者离开了河边） */
function stopRiding() {
  player.riding = false;
  player.lookUp = CONFIG.camera.pitchMax;
  player.boomLimit = Infinity;
  rideSailHinted = false;
  ui.setRiding(false);
}

/** 从河边回到入口前：大厅的洞口，或者大门旁边的石屋 */
function leaveRide(side = rideSide) {
  transition(() => {
    if (!inRide) return;
    exitRide();
    const back = side === 'lobby' ? CAVE_BACK : GATE_BACK;
    player.teleport(back.x, back.z, back.yaw);
  });
}

/** 走到船边，坐到（离点的那个座位最近的）空座上 */
function boardBoat(want: number) {
  if (!inRide || player.riding || world.ride.aboard()) return;
  const seat = world.ride.seatNear(want);
  if (!seat) return ui.toast(STR.boatComing);
  player.walkTo(seat.exit.x, seat.exit.z, 0.3, () => {
    // 走过去的这一会儿，船可能开走了，座位也可能被别人坐了
    const now = world.ride.seatNear(seat.code);
    if (!now || !world.ride.claim(now.code)) return ui.toast(STR.boatComing);
    player.sit(now.x, now.z, now.facing, now.exit);
    seatLift = now.lift;
    player.riding = true;
    player.lookUp = CONFIG.cave.lookUp;
    ui.setRiding(true);
    ui.whisper(STR.boatWait);
  });
}

/** 河边的每一帧：船一班班地走；自己坐在船上时，小人和镜头跟着船 */
function updateRide(dt: number, t: number) {
  const p = world.ride.update(pending && player.riding ? 0 : dt, t, player.pos);
  // 进洞的船靠上了洞里的码头：下船，站到码头上
  const landed = world.ride.takeArrival();
  if (landed) {
    player.sit(player.pos.x, player.pos.z, player.facing, landed);
    player.stand();
    stopRiding();
    standAt('lobby');
    ui.whisper(STR.rideArrive);
    return;
  }
  if (!p) {
    // 走回石台后面的门洞，就回到外面
    const out = pending ? null : world.ride.portalAt(player.pos.x, player.pos.z);
    if (out) leaveRide(out);
    return;
  }
  if (!player.riding) return;
  if (p.sailing && !rideSailHinted) {
    rideSailHinted = true;
    ui.whisper(rideSide === 'lobby' ? STR.rideStart : STR.rideStartIn);
  }
  player.pos.x = p.x;
  player.pos.z = p.z;
  player.facing = p.facing;
  player.yaw += p.turn;
  player.boomLimit = p.boom;
  world.setAmbience(p.ambience);
  // 出洞的船到了终点：画面暗下去，再亮起来时站在洞口外那座码头上（不是步道上的河灯码头）
  if (p.done && !pending) {
    transition(() => {
      if (!inRide) return;
      stopRiding();
      standAt('gate');
      const land = world.ride.dockLanding('outer');
      player.teleport(land.x, land.z, land.yaw, land.pitch);
      player.pos.y = player.ground;
      ui.whisper(STR.rideEnd);
    });
  }
}

/** 去别的地方：如果正在影厅或船上（或正在进出），先让画面暗下去再过去 */
function travel(dest: () => void) {
  if (!inCinema && !inRide && !pending) return dest();
  transition(() => {
    if (inCinema) exitCinema();
    if (inRide) exitRide();
    dest();
  });
}

/** 坐下后镜头慢慢转去的方向；访客自己拖动视角或站起来就不再转 */
let swing: number | null = null;

/** 坐着时小人比站着高出多少（沙发、影厅座椅、船上的坐面高度不一样） */
let seatLift = 0;

/** 走到座位前坐下 */
function sitDown(seat: { x: number; z: number; facing: number; yaw: number; lift: number; exit: { x: number; z: number } }) {
  player.walkTo(seat.exit.x, seat.exit.z, 0.25, () => {
    player.sit(seat.x, seat.z, seat.facing, seat.exit);
    seatLift = seat.lift;
    swing = seat.yaw;
  });
}

// ---------- 悬停与点击 ----------
const mouse = { x: 0, y: 0, inside: false, isMouse: false };

function clearHover() {
  ui.setTooltip(null);
  canvas.classList.remove('pointing');
  if (!ui.detailOpen) interaction?.setHighlight(null);
}

canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = true;
  mouse.isMouse = e.pointerType === 'mouse';
});
canvas.addEventListener('pointerleave', () => {
  mouse.inside = false;
  clearHover();
});
canvas.addEventListener('pointerdown', () => canvas.classList.add('dragging'));
window.addEventListener('pointerup', () => canvas.classList.remove('dragging'));

player.onTap = (x, y) => {
  if (!entered || !interaction || blocked || pending || player.riding || (inRide && world.ride.aboard())) return;
  if (ui.detailOpen) {
    // 单宠物视角里：点信可以读信，点桌子、照片这些不做事，点外面退出
    const part = world.shrine.pick(x, y, camera);
    if (part === 'letter') ui.openPetLetters();
    else if (!part) ui.closeDetail();
    return;
  }
  const hit = interaction.pick(x, y);
  if (!hit) {
    // 没点到东西：点的是地面，让小人走过去
    const p = interaction.ground(x, y);
    if (!p) return;
    player.walkTo(p.x, p.z);
    marker.show(p.x, world.heightAt(p.x, p.z), p.z);
    return;
  }
  marker.hide();
  if (hit.kind === 'pet') {
    const { entry } = hit;
    if (!hit.far) return openPet(entry);
    // 离得远：先走到相框前，到了再打开
    const x = entry.center.x + entry.normal.x * 1.5;
    const z = entry.center.z + entry.normal.z * 1.5;
    player.walkTo(x, z, 0.3, () => openPet(entry));
    marker.show(x, world.heightAt(x, z), z);
  } else if (hit.far) {
    player.walkTo(hit.at.x, hit.at.z, 2.4, hit.item.onClick);
  } else hit.item.onClick();
};

function updateHover() {
  if (!interaction || !entered || blocked || !mouse.inside || !mouse.isMouse || player.dragging) return;
  if (ui.detailOpen) {
    // 单宠物视角里只有那摞信可以点
    if (world.shrine.pick(mouse.x, mouse.y, camera) !== 'letter') return clearHover();
    ui.setTooltip(STR.tipLetters, mouse.x, mouse.y);
    canvas.classList.add('pointing');
    return;
  }
  const hit = interaction.pick(mouse.x, mouse.y);
  if (!hit) {
    clearHover();
    return;
  }
  ui.setTooltip(hit.label, mouse.x, mouse.y);
  canvas.classList.add('pointing');
  interaction.setHighlight(hit.kind === 'pet' ? hit.entry : null);
}

ui.bindJoystick(
  (x, y) => player.stick.set(x, y),
  (x, y) => player.onTap(x, y),
);

// ---------- 画质与尺寸 ----------
function pixelRatio() {
  return Math.min(window.devicePixelRatio, quality === 'high' ? 1.5 : 1);
}

function applyQuality() {
  const pr = pixelRatio();
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  if (world.moonLight) world.moonLight.castShadow = quality === 'high';
  world.setLightBudget(quality === 'high' ? CONFIG.lights.pool : CONFIG.lights.poolLow);
  if (crowd) crowd.limit = quality === 'high' ? CONFIG.visitors.count : CONFIG.visitors.countLow;
  if (world.shrine) world.shrine.dusty = quality === 'high';
  resize();
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // 窗口变化后重新计算镜头距离，保证纪念角仍然完整可见
  const entry = world.shrine?.entry;
  if (entry && player.focused) player.focusOn(world.shrine.center, world.shrine.normal, shrineDistance());
}
window.addEventListener('resize', resize);

// ---------- 主循环 ----------
const clock = new THREE.Clock();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (inRide) updateRide(dt, t);
  player.update(dt);
  pose.x = player.pos.x;
  pose.y = player.pos.y;
  pose.z = player.pos.z;
  pose.facing = player.facing;
  pose.phase = player.phase;
  pose.stride = player.stride;
  // 坐下以后，镜头慢慢转到座位朝的方向
  if (swing !== null) {
    if (!player.seated || player.dragging) swing = null;
    else player.yaw += Math.atan2(Math.sin(swing - player.yaw), Math.cos(swing - player.yaw)) * (1 - Math.exp(-dt * 2.5));
  }
  pose.sit += ((player.seated ? 1 : 0) - pose.sit) * (1 - Math.exp(-dt * 3.5));
  pose.y += seatLift * pose.sit;
  avatar.set(0, pose, t);
  // 在它的角落里，自己的小人不出现
  avatar.opacity = player.fade * selfShow;
  avatar.commit();
  if (!player.walking) marker.hide();
  marker.update(dt, t);
  crowd?.update(dt, t);
  // 主场景始终按原来的玩家状态更新；客厅用自己的场景、灯光和动画循环
  world.update(dt, t, camera, player.pos, pixelRatio());
  world.shrine.update(dt);
  guide.update(t, player.pos);
  interaction?.update(t);
  // 走进大厅右墙的门厅就进影厅；在影厅里走进后门的门厅就回大厅
  if (!pending && entered) {
    if (inCinema) {
      if (inCinemaExit(player.pos.x, player.pos.z)) leaveCinema();
    } else if (!inRide && inCinemaDoor(player.pos.x, player.pos.z)) enterCinema();
    else if (!inRide && inCaveDoor(player.pos.x, player.pos.z)) enterRide('lobby');
    else if (!inRide && inGateDoor(player.pos.x, player.pos.z)) enterRide('gate');
  }
  updateDiscovery();
  updateHover();

  if (quality === 'high') composer.render(dt);
  else renderer.render(renderPass.scene, camera);
}

/** 河灯 / 孔明灯 / 烧信被服务端拒绝时：统一的提示 */
function riteError(error: unknown) {
  if (error instanceof ApiError && error.code === 'rite_limit') ui.toast(STR.riteLimit);
  else ui.toast(STR.riteFailed);
}

/** 星火的颜色：每个里程碑换一种灯罩色 */
let sparkTint: number | null = null;
let lastSparks = -1;

function sparkColor(lifetime: number): number | null {
  if (lifetime >= 200) return 0xc9d8ff;
  if (lifetime >= 100) return 0xa8e8c8;
  if (lifetime >= 60) return 0xffd7a0;
  if (lifetime >= 30) return 0xffb3c1;
  if (lifetime >= 10) return 0xfff1d6;
  return null;
}

/** 星火：设置菜单里的进度，以及跨过里程碑时的一句提示 */
async function refreshSparks() {
  if (!bootstrap.apiOnline) return;
  try {
    const { sparks } = await tributes.me();
    ui.setSparks(sparks);
    if (lastSparks >= 0 && sparks.lifetime > lastSparks) {
      const crossed = sparks.milestones.filter((m) => m > lastSparks && m <= sparks.lifetime);
      const top = crossed.at(-1);
      if (top !== undefined) ui.toast(STR.sparkUnlocked(top, STR.sparkUnlocks[top] ?? ''));
    }
    lastSparks = sparks.lifetime;
    sparkTint = sparkColor(sparks.lifetime);
  } catch {
    ui.setSparks(null);
  }
}

/** 今天的河灯、这个月的孔明灯有多少盏，自己还剩几次 */
async function refreshHall() {
  try {
    const hall = await tributes.hall();
    ui.setHall(hall);
    world.setRiverTide(hall.week.river);
  } catch {
    ui.setHall(null);
  }
}

// ---------- 启动 ----------
async function boot() {
  quality = ui.isTouch ? 'low' : 'high';
  ui.setQualityLabel(quality);
  player.teleport(pathX(CONFIG.player.spawnZ), CONFIG.player.spawnZ, 0);

  player.heightAt = guide.heightAt = (x, z) => world.heightAt(x, z);
  const steps = world.steps();
  for (let i = 0; i < steps.length; i++) {
    const [, run] = steps[i];
    ui.setProgress(i / steps.length);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    run();
  }
  interaction = new Interaction(camera, world, player.pos);
  world.setOwnLetters(store.ownLetters());
  // 其他访客：现在是本地模拟的；以后接后端时把这里换成从网络收状态的 VisitorSource
  crowd = new Crowd(scene, new SimulatedVisitors(world), CONFIG.visitors.count);
  crowd.hidden = prefs.solo;
  ui.setSoloLabel(prefs.solo);
  applyQuality();
  ui.setProgress(1);
  renderer.setAnimationLoop(frame);
  // 等第一帧（着色器编译）结束后再显示入口按钮
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
  ui.ready();
  if (bootstrap.apiOnline) {
    void refreshHall();
    void refreshSparks();
  }

  // 专属链接 /p/<名字>：入口按钮写它的名字，按下后直接到它那里
  const token = linkToken(location.pathname, location.search);
  if (token) {
    let pet = findPetByLink(token);
    // 改过名的旧链接：本地列表里找不到，问一下服务端这个名字现在是谁的
    if (!pet && bootstrap.apiOnline) {
      try {
        const dto = await apiFetch<PetDto>(`/api/pets/${encodeURIComponent(token)}`);
        pet = petById.get(dto.id);
      } catch {
        // 链接不对或网络不行：下面统一按“找不到了”处理
      }
    }
    if (pet?.isReal && pet.slug) {
      arrival = pet.slot;
      ui.setEnterLabel(STR.enterVisit(pet.name));
      // 名字改过、或者用的是旧格式链接：把地址栏换回当前名字，但不打断访客
      const url = new URL(location.href);
      url.searchParams.delete('pet');
      url.pathname = petPath(pet.slug);
      if (url.href !== location.href) history.replaceState(null, '', url);
    } else {
      // 它已经不在了（被主人删掉，或者链接不对）：照常进来，说一声，地址改回去
      const url = new URL(location.href);
      url.searchParams.delete('pet');
      url.pathname = '/';
      history.replaceState(null, '', url);
      ui.toast(STR.linkMissing);
    }
  }
  syncFloorUi();
  exposeDev();
}

function exposeDev() {
  if (import.meta.env.DEV) {
    Object.assign(window, { __memorial: { player, world, ui, camera, renderer, renderPass, avatar, crowd } });
  }
}

void boot();
