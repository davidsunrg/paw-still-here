import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Pet } from '../data/pets';
import { glowTexture } from './textures';
import type { SlotInfo } from './World';

/** 星星在墙顶上多高；墙顶 5 米，星星再往上一点 */
const BAND = CONFIG.wallH + 0.45;
/** 亮度达到这个程度的星才会连成星座（灯火约 40 以上） */
const LINK_AT = 0.8;
/** 最多连多少条线，避免一眼看过去像网 */
const MAX_LINKS = 90;

interface Star {
  x: number;
  y: number;
  z: number;
  k: number;
  light: number;
}

/**
 * 星图：每只宠物累计的灯火（所有人给它的心意）在它那一格的上方点亮一颗星，
 * 心里最亮的那些星彼此连成星座。只有夜空，不显示名字和数字，也不排名。
 */
export class StarMap {
  private group = new THREE.Group();
  private points: THREE.Points | null = null;
  private lines: THREE.LineSegments | null = null;
  private material: THREE.ShaderMaterial;
  private lineMaterial: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: glowTexture() },
        time: { value: 0 },
        /** 把世界尺寸的米换算成屏幕像素：height / (2 tan(fov/2)) */
        scale: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float scale;
        varying vec3 vColor;
        varying float vPhase;
        void main() {
          vColor = aColor;
          vPhase = aPhase;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * scale / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform float time;
        varying vec3 vColor;
        varying float vPhase;
        void main() {
          vec4 tex = texture2D(map, gl_PointCoord);
          float twinkle = 0.84 + 0.16 * sin(time * 1.5 + vPhase);
          gl_FragColor = vec4(vColor * tex.rgb * tex.rgb * twinkle, tex.a);
        }`,
    });
    this.lineMaterial = new THREE.LineBasicMaterial({
      color: 0x9fb8e8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.group.renderOrder = 4;
    scene.add(this.group);
  }

  update(pets: Array<Pet | undefined>, slots: Map<string, SlotInfo>) {
    const stars: Star[] = [];
    for (const pet of pets) {
      if (!pet || !pet.light || pet.light <= 0) continue;
      const info = slots.get(pet.id);
      if (!info) continue;
      const { center } = info.entry;
      const k = Math.min(1, Math.log(1 + pet.light) / Math.log(1 + 80));
      // 每颗星的位置按它的格号做一点固定的抖动，看起来不排成一条直线
      const h1 = hash(pet.slot * 1.37 + 0.11);
      const h2 = hash(pet.slot * 2.71 + 0.53);
      stars.push({
        x: center.x + (h1 - 0.5) * 1.1,
        y: BAND + h2 * 1.5,
        z: center.z + (h2 - 0.5) * 1.1,
        k,
        light: pet.light,
      });
    }

    const positions = new Float32Array(stars.length * 3);
    const colors = new Float32Array(stars.length * 3);
    const sizes = new Float32Array(stars.length);
    const phases = new Float32Array(stars.length);
    const warm = new THREE.Color(0xffe6bd);
    const cool = new THREE.Color(0xcfdcff);
    const c = new THREE.Color();
    stars.forEach((star, i) => {
      positions.set([star.x, star.y, star.z], i * 3);
      c.copy(warm).lerp(cool, 0.2 * star.k).multiplyScalar(0.5 + 0.7 * star.k);
      colors.set([c.r, c.g, c.b], i * 3);
      sizes[i] = 0.05 + 0.11 * star.k;
      phases[i] = hash(star.x * 3.1 + star.z * 7.7) * Math.PI * 2;
    });

    this.clearPoints();
    if (stars.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      this.points = new THREE.Points(geometry, this.material);
      this.points.frustumCulled = false;
      this.group.add(this.points);
    }

    this.lines?.geometry.dispose();
    this.lines?.removeFromParent();
    this.lines = null;
    const links = constellations(stars);
    if (links.length) {
      const linePositions = new Float32Array(links.length * 6);
      links.forEach(([a, b], i) => {
        linePositions.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
      this.lines = new THREE.LineSegments(geometry, this.lineMaterial);
      this.lines.frustumCulled = false;
      this.group.add(this.lines);
    }
  }

  /** 闪烁的相位用时间推进；scale 是「米 → 像素」的比例 */
  tick(t: number, scale: number) {
    this.material.uniforms.time!.value = t;
    this.material.uniforms.scale!.value = scale;
  }

  private clearPoints() {
    if (!this.points) return;
    this.points.geometry.dispose();
    this.points.removeFromParent();
    this.points = null;
  }
}

/**
 * 最亮的那一批星里，每颗星只连最近的一颗，距离太远不连。
 * 结果是散落的几组星，而不是一张网。
 */
function constellations(stars: Star[]): Array<[Star, Star]> {
  const bright = stars.filter((star) => star.k >= LINK_AT);
  const links: Array<[Star, Star]> = [];
  const used = new Set<Star>();
  for (const star of bright) {
    if (used.has(star)) continue;
    let best: Star | null = null;
    let bestDist = 1.5;
    for (const other of bright) {
      if (other === star || used.has(other)) continue;
      const d = Math.hypot(other.x - star.x, other.y - star.y, other.z - star.z);
      if (d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    if (best) {
      links.push([star, best]);
      used.add(star);
      used.add(best);
      if (links.length >= MAX_LINKS) break;
    }
  }
  return links;
}

/** 稳定的伪随机：同一只宠物每次进来星的位置都一样 */
function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
