import * as THREE from 'three';
import { canvasTexture, makeCanvas } from './textures';
import type { World } from './World';

/** 地上的一串爪印：平时很淡，走到附近就亮起来 */
const PAW_SIZE = 0.7;
const LIT_RADIUS = 1.15;

function pawTexture() {
  const [canvas, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#ffffff';
  const pad = (x: number, y: number, rx: number, ry: number, rot: number) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  };
  pad(32, 43, 13, 10, 0);
  pad(17, 24, 6, 8, -0.42);
  pad(27, 17, 6, 8, -0.16);
  pad(38, 17, 6, 8, 0.16);
  pad(48, 24, 6, 8, 0.42);
  return canvasTexture(canvas);
}

export class PawTrail {
  private mesh: THREE.InstancedMesh;
  private pos: THREE.Vector3[] = [];
  private rot: number[] = [];
  private lit: Float32Array;
  private base = new THREE.Color(0xffd9a0);
  private color = new THREE.Color();

  constructor(w: World, origin: { x: number; z: number }) {
    // 中庭一串：从入口一直走到最后一排墙前就停，不跟到尽头窗
    for (let i = 0; i < 23; i++) {
      const z = -19.5 - i * 1.35;
      const x = (i % 2 ? 0.18 : -0.18) + Math.sin(i * 0.6) * 0.12;
      this.pos.push(new THREE.Vector3(origin.x + x, 0.06, origin.z + z));
      this.rot.push(i % 2 ? 0.12 : -0.12);
    }
    // 每条横过道都放，包括入口和第一排之间的那一条；第一排前面也有
    for (let row = 0; row < 6; row++) {
      const z = origin.z - 23 - row * 6;
      const jitter = row % 2 ? 0.06 : -0.06;
      for (const side of [-1, 1] as const) {
        // 每面 14.4m 的墙前放 3 枚，正好对着三段 4.8m 的墙心
        for (const group of [10.6, 28.5]) {
          for (const dx of [-4.8, 0, 4.8]) {
            const x = side * (group + dx);
            this.pos.push(new THREE.Vector3(origin.x + x, 0.06, z));
            this.rot.push(side < 0 ? Math.PI / 2 + jitter : -Math.PI / 2 + jitter);
          }
        }
      }
    }

    const geo = new THREE.PlaneGeometry(PAW_SIZE, PAW_SIZE).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: pawTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.pos.length);
    this.mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.pos.forEach((p, i) => {
      e.set(0, this.rot[i]!, 0, 'YXZ');
      q.setFromEuler(e);
      m.compose(p, q, new THREE.Vector3(1, 1, 1));
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, this.color.copy(this.base).multiplyScalar(0.16));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    w.scene.add(this.mesh);
    this.lit = new Float32Array(this.pos.length);
    w.updaters.push((dt, _t, who) => this.update(dt, who));
  }

  private update(dt: number, who: THREE.Vector3) {
    const colors = this.mesh.instanceColor;
    if (!colors) return;
    for (let i = 0; i < this.pos.length; i++) {
      const p = this.pos[i]!;
      const near = Math.hypot(who.x - p.x, who.z - p.z) < LIT_RADIUS;
      // 走近立刻亮，走开后慢慢暗下去
      this.lit[i] = near ? 1 : Math.max(0, this.lit[i]! - dt * 0.7);
      const k = 0.3 + this.lit[i]! * 1.35;
      this.color.copy(this.base).multiplyScalar(k);
      colors.setXYZ(i, this.color.r, this.color.g, this.color.b);
    }
    colors.needsUpdate = true;
  }
}
