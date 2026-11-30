// Décors 3D : un maillage instancié par pièce de chaque type d'objet, reconstruit quand la caméra change de zone.
import * as THREE from 'three';
import { PropField, LIGHTS } from '../../../shared/obstacles.js';
import { hash } from '../../../shared/rng.js';

const TAU = Math.PI * 2;
const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.85 }, o || {}));
// Icosphère bosselée (feuillage, rochers) pour éviter les formes trop lisses
function lumpy(r, detail, amp, seed) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 0.31 + seed) * Math.cos(v.y * 0.27 + seed * 2) * Math.sin(v.z * 0.29 + seed * 3);
    v.multiplyScalar(1 + n * amp);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export class Props {
  constructor(core) {
    this.core = core;
    this.parts = {};
    this.key = '';
    this.lights = [];
    this.field = null;
    this.build();
    // Halo lumineux au sol sous les lampadaires et citrouilles (la nuit)
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,210,130,1)'); gr.addColorStop(0.45, 'rgba(255,180,90,0.45)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.glowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glowMat, 240);
    this.glow.frustumCulled = false; this.glow.count = 0;
    core.scene.add(this.glow);
  }
  build() {
    const M = {
      bark: std(0x6d4c35), barkD: std(0x4e3626), leaf: std(0x3f8f3a, { flatShading: true }), leaf2: std(0x58a84a, { flatShading: true }), leaf3: std(0x2f7a32, { flatShading: true }),
      pine: std(0x2d6a3a, { flatShading: true }), pine2: std(0x3b8447, { flatShading: true }),
      rock: std(0x9ea7ad, { flatShading: true }), rockD: std(0x7d868c, { flatShading: true }), moss: std(0x6a9a3e, { flatShading: true }),
      sand: std(0xc98d5a, { flatShading: true }), bush: std(0x4f9a36, { flatShading: true }), berry: std(0xe53935, { roughness: 0.4 }),
      wood: std(0xc68b4e), woodD: std(0x8d5a2b), ring: std(0xd7b98a), stone: std(0xa9b0b8, { flatShading: true }), stoneD: std(0x8a9098, { flatShading: true }),
      red: std(0xd32f2f, { roughness: 0.5 }), redD: std(0x9a1b1b), white: std(0xf2f2f2), stem: std(0xf3ead8), spots: std(0xffffff, { roughness: 0.5 }),
      glass: std(0x22313f, { metalness: 0.6, roughness: 0.15 }), tire: std(0x1c1c22, { roughness: 0.9 }), rim: std(0xb0b6bf, { metalness: 0.7, roughness: 0.3 }),
      metal: std(0x5a6170, { metalness: 0.6, roughness: 0.4 }), green: std(0x2e7d4f), greenL: std(0x38935d), trash: std(0x5f7d6b),
      orange: std(0xff7a1a, { roughness: 0.5 }), cactus: std(0x4caf50, { flatShading: true }), cactusD: std(0x3b8f3e, { flatShading: true }), flower: std(0xff6fa8),
      bone: std(0xf1ead6), dry: std(0x8d6e4f), soil: std(0x5a4636), black: std(0x26262e),
      pumpkin: std(0xff8a1f, { emissive: 0x7a3000, emissiveIntensity: 0.6 }), pface: new THREE.MeshBasicMaterial({ color: 0xffd25a, toneMapped: false }),
      coffin: std(0x7b5035), bulb: new THREE.MeshBasicMaterial({ color: 0xfff1b8, toneMapped: false }), light: new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false }),
      rust: std(0x8a4b2a, { roughness: 0.9 }),
    };
    const car = c => std(c, { metalness: 0.45, roughness: 0.35 });
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const CY = (rt, rb, h, s) => new THREE.CylinderGeometry(rt, rb, h, s || 12);
    const SP = (r, w, h) => new THREE.SphereGeometry(r, w || 14, h || 10);
    const CO = (r, h, s) => new THREE.ConeGeometry(r, h, s || 10);
    const P = (geo, mat, x, y, z, rx, ry, rz, sx, sy, sz, noShadow) => ({
      geo, mat, shadow: !noShadow,
      m: new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ')), new THREE.Vector3(sx || 1, sy || 1, sz || 1)),
    });
    const carParts = mat => [
      P(B(76, 14, 38), mat, 0, 13), P(B(70, 4, 36), M.black, 0, 6.5), P(B(40, 14, 34), M.glass, -4, 26), P(B(38, 2.4, 32), mat, -4, 34),
      ...[[-24, 19], [24, 19], [-24, -19], [24, -19]].flatMap(([x, z]) => [P(CY(7.5, 7.5, 6, 16), M.tire, x, 7.5, z, Math.PI / 2), P(CY(4, 4, 6.4, 12), M.rim, x, 7.5, z, Math.PI / 2, 0, 0, 1, 1, 1, true)]),
      P(B(2, 4, 8), M.light, 38.5, 15, 12, 0, 0, 0, 1, 1, 1, true), P(B(2, 4, 8), M.light, 38.5, 15, -12, 0, 0, 0, 1, 1, 1, true),
      P(B(2, 3, 8), M.red, -38.5, 15, 12, 0, 0, 0, 1, 1, 1, true), P(B(2, 3, 8), M.red, -38.5, 15, -12, 0, 0, 0, 1, 1, 1, true),
      P(B(78, 3, 6), M.metal, 0, 9, 0, 0, Math.PI / 2, 0, 0.5, 1, 1, true), P(B(10, 1, 14), M.rust, 20, 20.3, 8, 0, 0.4, 0, 1, 1, 1, true),
    ];
    const fern = [], twigs = [], grassClump = [];
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; fern.push(P(B(5, 1.2, 22), i % 2 ? M.bush : M.leaf2, Math.sin(a) * 9, 4, Math.cos(a) * 9, -0.4, a)); }
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; twigs.push(P(CY(0.6, 1.3, 22, 5), M.dry, Math.sin(a) * 5, 9, Math.cos(a) * 5, 0.75, a)); }
    const leafy = (s, mat, x, y, z) => P(lumpy(s, 1, 0.12, x + y), mat, x, y, z);
    const R = {
      tree: [P(CY(3.8, 6.5, 48, 9), M.bark, 0, 24), P(CY(1.8, 3, 20, 6), M.bark, 8, 42, 0, 0, 0, -0.8), P(CY(5, 8, 6, 9), M.barkD, 0, 3),
        leafy(28, M.leaf, 0, 66, 0), leafy(21, M.leaf2, 15, 82, -8), leafy(19, M.leaf3, -16, 74, 9), leafy(16, M.leaf2, 4, 92, 6), leafy(14, M.leaf, -6, 58, -18)],
      pine: [P(CY(3, 4.5, 28, 7), M.bark, 0, 14), P(CO(31, 42, 10), M.pine, 0, 44), P(CO(25, 36, 10), M.pine2, 0, 66, 0, 0, 0.3), P(CO(18, 30, 10), M.pine, 0, 86, 0, 0, 0.6), P(CO(10, 22, 8), M.pine2, 0, 104)],
      deadtree: [P(CY(3.5, 6, 60, 7), M.barkD, 0, 30), P(CY(1.5, 2.8, 30, 5), M.barkD, 10, 52, 0, 0, 0, -0.9), P(CY(1.5, 2.8, 26, 5), M.barkD, -9, 46, 4, 0.3, 0, 0.9),
        P(CY(1.2, 2.2, 22, 5), M.barkD, 2, 62, -9, -0.9), P(CY(0.8, 1.4, 14, 5), M.barkD, 18, 62, 0, 0, 0, -0.3)],
      rock: [P(lumpy(17, 1, 0.18, 3), M.rock, 0, 6, 0, 0.3, 0.5, 0, 1.2, 0.62, 1), P(lumpy(9, 1, 0.2, 5), M.rockD, 14, 3, 8, 0, 0, 0, 1, 0.7, 1), P(lumpy(10, 1, 0.1, 7), M.moss, -3, 13, -2, 0, 0, 0, 1.1, 0.35, 0.9, true)],
      sandrock: [P(lumpy(18, 1, 0.2, 9), M.sand, 0, 7, 0, 0.2, 0.8, 0.1, 1.25, 0.7, 1), P(lumpy(8, 1, 0.2, 2), M.sand, -16, 3, 6, 0, 0, 0, 1, 0.8, 1)],
      bush: [P(lumpy(11, 1, 0.15, 1), M.bush, -8, 9, 2), P(lumpy(12, 1, 0.15, 2), M.bush, 8, 10, -2), P(lumpy(10, 1, 0.15, 3), M.leaf2, 0, 15, 6),
        P(SP(1.6, 8, 6), M.berry, -4, 17, 12, 0, 0, 0, 1, 1, 1, true), P(SP(1.6, 8, 6), M.berry, 9, 18, 5, 0, 0, 0, 1, 1, 1, true), P(SP(1.6, 8, 6), M.berry, -12, 14, 8, 0, 0, 0, 1, 1, 1, true)],
      stump: [P(CY(13, 15, 12, 14), M.bark, 0, 6), P(CY(12.5, 12.5, 0.6, 14), M.ring, 0, 12.3, 0, 0, 0, 0, 1, 1, 1, true), P(CY(3, 5, 10, 6), M.bark, 14, 2, 0, 0, 0, 1.3), P(lumpy(5, 0, 0.1, 4), M.moss, -6, 12.5, 4, 0, 0, 0, 1, 0.3, 1, true)],
      crate: [P(B(26, 26, 26), M.wood, 0, 13), P(B(27, 4, 27), M.woodD, 0, 3, 0, 0, 0, 0, 1, 1, 1, true), P(B(27, 4, 27), M.woodD, 0, 23, 0, 0, 0, 0, 1, 1, 1, true), P(B(3.5, 30, 27.5), M.woodD, 0, 13, 0, 0, 0, 0.8, 1, 1, 1, true)],
      barrel: [P(CY(11, 11, 28, 16), M.red, 0, 14), P(CY(11.5, 11.5, 2, 16), M.redD, 0, 6, 0, 0, 0, 0, 1, 1, 1, true), P(CY(11.5, 11.5, 2, 16), M.redD, 0, 22, 0, 0, 0, 0, 1, 1, 1, true), P(CY(10, 10, 0.6, 16), M.black, 0, 28.2, 0, 0, 0, 0, 1, 1, 1, true), P(B(8, 6, 1), M.white, 0, 14, 11, 0, 0, 0, 1, 1, 1, true)],
      grave: [P(B(24, 24, 7), M.stone, 0, 12), P(CY(12, 12, 7, 18), M.stone, 0, 24, 0, Math.PI / 2), P(B(14, 2, 1), M.stoneD, 0, 20, 3.6, 0, 0, 0, 1, 1, 1, true), P(B(14, 2, 1), M.stoneD, 0, 15, 3.6, 0, 0, 0, 1, 1, 1, true), P(B(30, 3, 16), M.soil, 0, 1.5, 7, 0, 0, 0, 1, 1, 1, true), P(lumpy(4, 0, 0.1, 8), M.moss, 9, 3, 4, 0, 0, 0, 1, 0.5, 1, true)],
      cross: [P(B(6, 40, 6), M.stone, 0, 20), P(B(24, 6, 6), M.stone, 0, 30), P(B(20, 3, 12), M.soil, 0, 1.5, 5, 0, 0, 0, 1, 1, 1, true)],
      log: [P(CY(9, 9, 64, 14), M.bark, 0, 9, 0, 0, 0, Math.PI / 2), P(CY(8.6, 8.6, 0.6, 14), M.ring, 32.2, 9, 0, 0, 0, Math.PI / 2, 1, 1, 1, true), P(CY(8.6, 8.6, 0.6, 14), M.ring, -32.2, 9, 0, 0, 0, Math.PI / 2, 1, 1, 1, true), P(lumpy(6, 0, 0.1, 2), M.moss, 8, 17, 2, 0, 0, 0, 1.6, 0.35, 1, true)],
      mushroom: [P(CY(2.5, 3, 10, 8), M.stem, 0, 5), P(SP(8, 14, 8), M.red, 0, 10, 0, 0, 0, 0, 1, 0.6, 1), P(SP(1.4, 6, 4), M.spots, 3, 14, 3, 0, 0, 0, 1, 1, 1, true), P(SP(1.2, 6, 4), M.spots, -4, 13.6, 1, 0, 0, 0, 1, 1, 1, true),
        P(CY(2, 2.4, 7, 8), M.stem, 10, 3.5, 6), P(SP(6, 12, 8), M.red, 10, 7, 6, 0, 0, 0, 1, 0.6, 1), P(SP(1.1, 6, 4), M.spots, 12, 10, 8, 0, 0, 0, 1, 1, 1, true)],
      fern,
      car: carParts(car(0xe63946)), carB: carParts(car(0x3f8efc)), carC: carParts(car(0xffc93c)),
      hydrant: [P(CY(5.5, 6.5, 18, 14), M.red, 0, 9), P(SP(6, 12, 8), M.red, 0, 18), P(CY(2.2, 2.2, 16, 8), M.redD, 0, 12, 0, 0, 0, Math.PI / 2), P(CY(7, 7, 2, 14), M.redD, 0, 1)],
      trash: [P(CY(11, 10, 24, 16), M.trash, 0, 12), P(CY(12, 12, 3, 16), M.metal, 0, 25.5), P(lumpy(7, 1, 0.2, 6), M.black, 15, 6, 8), P(lumpy(5, 1, 0.2, 2), M.black, -12, 4, 11)],
      cone: [P(B(20, 2, 20), M.orange, 0, 1), P(CO(8, 24, 14), M.orange, 0, 13), P(CY(5.2, 6.2, 4, 14), M.white, 0, 11, 0, 0, 0, 0, 1, 1, 1, true)],
      lamp: [P(CY(2.2, 3, 90, 8), M.metal, 0, 45), P(CY(4.5, 5.5, 6, 8), M.metal, 0, 3), P(B(4, 3, 22), M.metal, 0, 89, 9), P(B(12, 5, 12), M.metal, 0, 87, 20), P(B(9, 1.5, 9), M.bulb, 0, 84.3, 20, 0, 0, 0, 1, 1, 1, true)],
      dumpster: [P(B(64, 30, 40), M.green, 0, 15), P(B(66, 3, 42), M.greenL, 0, 31.5, 0, 0, 0, 0.05), P(B(60, 2, 2), M.metal, 0, 22, 20.5, 0, 0, 0, 1, 1, 1, true), P(lumpy(8, 1, 0.2, 3), M.black, 28, 7, 26)],
      cactus: [P(CY(7, 8, 50, 12), M.cactus, 0, 25), P(SP(7, 12, 8), M.cactus, 0, 50), P(CY(4, 4, 12, 8), M.cactusD, -10, 22, 0, 0, 0, Math.PI / 2),
        P(CY(4, 4, 16, 8), M.cactus, -15, 29), P(SP(4, 8, 6), M.cactus, -15, 37), P(CY(4, 4, 10, 8), M.cactusD, 9, 30, 0, 0, 0, Math.PI / 2),
        P(CY(4, 4, 14, 8), M.cactus, 13, 36), P(SP(4, 8, 6), M.cactus, 13, 43), P(SP(3, 8, 6), M.flower, 0, 57)],
      skull: [P(SP(7, 12, 10), M.bone, 0, 7), P(B(8, 5, 6), M.bone, 0, 2.5, 4), P(SP(1.6, 6, 4), M.black, -2.5, 7.5, 6, 0, 0, 0, 1, 1, 1, true), P(SP(1.6, 6, 4), M.black, 2.5, 7.5, 6, 0, 0, 0, 1, 1, 1, true)],
      tumbleweed: [P(new THREE.IcosahedronGeometry(14, 1), std(0xa67c4e, { wireframe: true }), 0, 14), P(new THREE.IcosahedronGeometry(10, 1), std(0x8d6e4f, { wireframe: true }), 0, 14, 0, 0.6, 0.4)],
      drybush: twigs,
      pumpkin: [P(SP(12, 16, 12), M.pumpkin, 0, 10, 0, 0, 0, 0, 1, 0.75, 1), P(CY(1.5, 2, 6, 6), M.bark, 0, 19.5), P(B(3, 3, 1), M.pface, -4, 12, 11.2, 0, 0, 0.78, 1, 1, 1, true), P(B(3, 3, 1), M.pface, 4, 12, 11.2, 0, 0, 0.78, 1, 1, 1, true), P(B(8, 2, 1), M.pface, 0, 6.5, 11.4, 0, 0, 0, 1, 1, 1, true)],
      coffin: [P(B(58, 10, 22), M.coffin, 0, 5), P(B(60, 2, 24), M.woodD, 0, 11), P(B(2, 12, 2), M.bone, -10, 12.5, 0, 0, 0, Math.PI / 2, 1, 0.5, 1, true), P(B(6, 1, 2), M.bone, -10, 12.5, 0, 0, 0, 0, 1, 1, 1, true)],
      grassClump,
    };
    for (const k in R) {
      this.parts[k] = R[k].map(pt => {
        const mesh = new THREE.InstancedMesh(pt.geo, pt.mat, 180);
        mesh.frustumCulled = false; mesh.castShadow = pt.shadow; mesh.receiveShadow = true;
        mesh.count = 0; mesh.visible = false;
        this.core.scene.add(mesh);
        return { mesh, m: pt.m };
      });
    }
    this.MB = new THREE.Matrix4(); this.ML = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.PV = new THREE.Vector3(); this.SV = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
  }
  setMap(id) {
    if (!this.field || this.field.map !== id) { this.field = new PropField(id, 150); this.key = ''; }
  }
  /**
   * @param hide  fonction (prop) → true pour masquer un objet (ex. devant le survivant du menu)
   */
  update(hide) {
    const core = this.core, c = core.camT, F = this.field;
    const key = F.map + ':' + Math.floor(c.x / 120) + ':' + Math.floor(c.z / 120) + ':' + Math.round(core.viewHX) + (hide ? 'm' : 'g');
    if (key === this.key) return;
    this.key = key;
    const cnt = {};
    for (const k in this.parts) cnt[k] = 0;
    this.lights = [];
    let ng = 0;
    const C = F.cell, hx = core.viewHX + 320, hz = core.viewHZ + 340;
    const x0 = Math.floor((c.x - hx) / C), x1 = Math.floor((c.x + hx) / C), z0 = Math.floor((c.z - hz) / C), z1 = Math.floor((c.z + hz) / C);
    const { MB, ML, Q, PV, SV, Y } = this;
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      for (const pr of F.props(cx, cz)) {
        if (Math.abs(pr.x - c.x) > hx || Math.abs(pr.y - c.z) > hz) continue;
        if (hide && hide(pr)) continue;
        const parts = this.parts[pr.kind];
        if (!parts || cnt[pr.kind] >= 180) continue;
        const i = cnt[pr.kind]++;
        // Légère variation de rotation (sauf objets alignés sur les rues)
        const jitter = F.map === 'ville' ? 0 : (hash(cx, cz, 77) - 0.5) * 0.9;
        Q.setFromAxisAngle(Y, -pr.rot + jitter); PV.set(pr.x, 0, pr.y); SV.set(pr.sc, pr.sc, pr.sc);
        MB.compose(PV, Q, SV);
        for (const pt of parts) { ML.multiplyMatrices(MB, pt.m); pt.mesh.setMatrixAt(i, ML); }
        if (LIGHTS[pr.kind]) {
          this.lights.push(pr);
          if (ng < 240) {
            const lamp = pr.kind === 'lamp';
            PV.set(pr.x, 0.6, pr.y + (lamp ? 20 * pr.sc : 0)); Q.identity(); SV.setScalar(lamp ? 230 : 120);
            MB.compose(PV, Q, SV); this.glow.setMatrixAt(ng++, MB);
          }
        }
      }
    }
    for (const k in this.parts) for (const pt of this.parts[k]) { pt.mesh.count = cnt[k]; pt.mesh.visible = cnt[k] > 0; pt.mesh.instanceMatrix.needsUpdate = true; }
    this.glow.count = ng; this.glow.instanceMatrix.needsUpdate = true;
  }
  // Lumières ponctuelles réutilisées pour les sources les plus proches (nuit)
  updateLights(night, px, pz) {
    const core = this.core, pool = core.pool;
    this.glowMat.opacity = Math.min(0.45, night * 0.5);
    this.glow.visible = night > 0.05;
    if (night > 0.05 && this.lights.length) {
      this.lights.sort((a, b) => ((a.x - px) ** 2 + (a.y - pz) ** 2) - ((b.x - px) ** 2 + (b.y - pz) ** 2));
      pool.forEach((l, i) => {
        const pr = this.lights[i];
        if (!pr || !l.visible) { l.intensity = 0; return; }
        const lamp = pr.kind === 'lamp';
        l.position.set(pr.x, lamp ? 80 * pr.sc : 20, pr.y + (lamp ? 20 * pr.sc : 0));
        l.color.setHex(lamp ? 0xffc46b : 0xff8a2a);
        l.distance = lamp ? 340 : 190;
        l.intensity = night * (lamp ? 1.9 : 1.3);
      });
    } else for (const l of pool) l.intensity = 0;
  }
}
