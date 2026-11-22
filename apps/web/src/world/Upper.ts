import * as THREE from 'three';
import { CONFIG, ZONES } from '../config';
import { STR } from '../i18n';
import type { Gallery } from './Gallery';
import { buildFloorMap } from './FloorMap';
import { buildDoorPlants, buildElevator, buildHallSofas, buildReception, buildStringLights } from './hallDressing';
import { buildLobbyWall } from './LobbyWall';
import { wallStrip } from './parts';
import { buildShortGallery } from './ShortWalls';
import { buildTree } from './Tree';
import { plankTexture, textMesh } from './textures';
import type { World } from './World';

/**
 * 二层及以上：和一层同一个布局，但建在主场景之外很远的地方。
 * 方形 Lobby（正门那面是实墙，右墙也没有影厅和河）+ 敞开的短墙大厅。
 */
export const UPPER = { x: 0, z: -320 };

/** 小人在楼上能走动的范围（Lobby + 短墙大厅） */
export const UPPER_ROOM = {
  minX: UPPER.x - 40,
  maxX: UPPER.x + 40,
  minZ: UPPER.z - 59,
  maxZ: UPPER.z - CONFIG.wallT / 2,
};

/** 从一层上来时站在哪：Lobby 里，面向大厅 */
export const UPPER_SPAWN = { x: UPPER.x, z: UPPER.z - 3.2, yaw: 0 };

export function buildUpper(w: World): Gallery {
  const { kit, scene } = w;
  const C = CONFIG.colors;
  const H = CONFIG.wallH;
  const T = CONFIG.wallT;
  const hw = CONFIG.hall.w / 2;
  const d = CONFIG.hall.d;
  const zc = UPPER.z - d / 2;
  const origin = { x: UPPER.x, z: UPPER.z };

  // ---------- Lobby 地面 ----------
  const planks = plankTexture();
  planks.repeat.set(CONFIG.hall.w / 2.4, d / 2.4);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(CONFIG.hall.w, d).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: planks, roughness: 0.55, color: 0xe6d2bb }),
  );
  floor.position.set(UPPER.x, 0.04, zc);
  floor.receiveShadow = true;
  scene.add(floor);

  // ---------- 墙：前面一整面，左右两面；后面完全敞开接大厅 ----------
  kit.box(UPPER.x, H / 2, UPPER.z, CONFIG.hall.w + T, H, T, C.wall);
  w.collide(UPPER.x, UPPER.z, CONFIG.hall.w + T, T, true);
  for (const s of [-1, 1]) {
    kit.box(UPPER.x + s * hw, H / 2, zc, T, H, d + T, C.wall);
    w.collide(UPPER.x + s * hw, zc, T, d + T, true);
    wallStrip(kit, UPPER.x + s * hw, zc, 0, d + T);
    for (const z of [UPPER.z, UPPER.z + ZONES.hallBack]) {
      kit.box(UPPER.x + s * hw, (H + 0.3) / 2, z, 0.75, H + 0.3, 0.75, 0xc8bca9);
      kit.glowBall(UPPER.x + s * hw, H + 0.52, z, 0.2, C.warm, 2.4);
    }
  }
  wallStrip(kit, UPPER.x, UPPER.z, CONFIG.hall.w, 0);

  // ---------- 串灯、墙上的字、纪念树、沙发 ----------
  buildStringLights(w, origin);
  const wallTitle = textMesh(STR.wallTitle, { height: 0.4, color: '#6b4a2e' });
  wallTitle.position.set(UPPER.x - hw + T / 2 + 0.02, 4.7, zc);
  wallTitle.rotation.y = Math.PI / 2;
  scene.add(wallTitle);
  const stay = textMesh(STR.wallTitleRight, { height: 0.4, color: '#6b4a2e', maxWidth: 4.6 });
  stay.position.set(UPPER.x + hw - T / 2 - 0.02, 2.55, zc);
  stay.rotation.y = -Math.PI / 2;
  scene.add(stay);

  w.addTree(buildTree(w, origin));
  buildHallSofas(w, origin, 'upper');
  buildLobbyWall(w, origin);

  // ---------- 接待台、电梯、门口植物 ----------
  buildReception(w, origin);
  buildElevator(w, origin);
  w.upperMap = buildFloorMap(w, origin, 'west');
  buildDoorPlants(w, origin);

  // ---------- Lobby 左墙 A + 后方短墙大厅 B–H ----------
  return buildShortGallery(w, origin, 'upper');
}
