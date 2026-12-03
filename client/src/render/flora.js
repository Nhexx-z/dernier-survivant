// Fleurs sauvages : massifs de couleur cohérente (une teinte dominante par massif, quelques intruses),
// fleurs isolées, plusieurs espèces (marguerite, bouton d'or, coquelicot, bleuet, lavande, trèfle).
// Placées sur le CPU par cellules du monde (déterministe), filtrées sur le GPU par le champ de végétation
// (pas de fleurs sur les chemins ni dans les rochers). Elles ondulent au vent et s'écartent au passage.
import * as THREE from 'three';
import { NOISE_GLSL } from './nature.js';
import { style } from './style.js';

// Bruit identique au GLSL (pour placer les massifs)
function fract(x) { return x - Math.floor(x); }
export function nHash(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
export function nNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = nHash(ix, iy), b = nHash(ix + 1, iy), c = nHash(ix, iy + 1), d = nHash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
export function nFbm(x, y) { return nNoise(x, y) * 0.5 + nNoise(x * 2.03 + 7.1, y * 2.03 + 7.1) * 0.3 + nNoise(x * 4.11 + 3.3, y * 4.11 + 3.3) * 0.2; }

/* ---------- Géométries (tige face caméra + corolle à plat, légèrement inclinée) ---------- */
// aPart : 0 tige, 1 pétale (aR = position radiale 0 → 1), 2 cœur
function flowerGeo(kind) {
  const pos = [], part = [], rad = [], idx = [];
  const v = (x, y, z, p, r) => { pos.push(x, y, z); part.push(p); rad.push(r); return pos.length / 3 - 1; };
  // tige (2 segments)
  const s0 = v(-0.09, 0, 0, 0, 0), s1 = v(0.09, 0, 0, 0, 0), s2 = v(-0.07, 0.5, 0, 0, 0.5), s3 = v(0.07, 0.5, 0, 0, 0.5), s4 = v(-0.05, 1, 0, 0, 1), s5 = v(0.05, 1, 0, 0, 1);
  idx.push(s0, s1, s3, s0, s3, s2, s2, s3, s5, s2, s5, s4);
  if (kind === 'spike') {
    // épi (lavande) : petites boules empilées le long du haut de la tige
    for (let k = 0; k < 6; k++) {
      const y = 0.62 + k * 0.085, r = 0.34 * (1 - k * 0.1);
      const c = v(0, y + 0.06, 0.02, 1, 0.2);
      const ring = [];
      for (let a = 0; a < 6; a++) { const t = a / 6 * Math.PI * 2; ring.push(v(Math.cos(t) * r, y, Math.sin(t) * r * 0.6 + 0.02, 1, 1)); }
      for (let a = 0; a < 6; a++) idx.push(c, ring[a], ring[(a + 1) % 6]);
    }
  } else {
    const petals = kind === 'daisy' ? 11 : kind === 'ball' ? 14 : 5, N = petals * 4;
    const c = v(0, 1.02, 0, 2, 0);
    const ring = [];
    for (let i = 0; i < N; i++) {
      const t = i / N * Math.PI * 2;
      let r;
      if (kind === 'daisy') r = 0.45 + 0.55 * Math.pow(Math.abs(Math.cos(t * petals / 2)), 0.35);
      else if (kind === 'ball') r = 0.55 + 0.25 * Math.abs(Math.cos(t * petals / 2));
      else r = 0.55 + 0.45 * Math.pow(Math.abs(Math.cos(t * petals / 2)), 0.7);
      ring.push(v(Math.cos(t) * r, 1 + (kind === 'cup' ? r * 0.25 : 0), Math.sin(t) * r, 1, r));
    }
    // cœur (anneau intérieur)
    const inner = [];
    const cr = kind === 'daisy' ? 0.24 : kind === 'ball' ? 0.0 : 0.18;
    if (cr > 0) for (let i = 0; i < 8; i++) { const t = i / 8 * Math.PI * 2; inner.push(v(Math.cos(t) * cr, 1.03, Math.sin(t) * cr, 2, 0)); }
    const cc = v(0, 1.05, 0, 2, 0);
    for (let i = 0; i < N; i++) idx.push(c, ring[(i + 1) % N], ring[i]);
    if (inner.length) for (let i = 0; i < 8; i++) idx.push(cc, inner[(i + 1) % 8], inner[i]);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aR', new THREE.Float32BufferAttribute(rad, 1));
  g.setIndex(idx);
  return g;
}

// Espèces : forme, couleur du cœur, taille de corolle, hauteur de tige
const SPECIES = [
  { kind: 'daisy', core: [1.0, 0.72, 0.1], size: [2.6, 3.4], h: [7, 12] },
  { kind: 'cup', core: [0.95, 0.75, 0.15], size: [2.0, 2.6], h: [6, 10] },
  { kind: 'cup', core: [0.08, 0.05, 0.06], size: [2.8, 3.6], h: [10, 15] },   // coquelicot
  { kind: 'daisy', core: [0.2, 0.22, 0.6], size: [2.2, 2.8], h: [8, 12] },    // bleuet
  { kind: 'spike', core: [0.4, 0.3, 0.7], size: [2.4, 3.0], h: [12, 18] },    // lavande
  { kind: 'ball', core: [0.9, 0.5, 0.7], size: [2.0, 2.4], h: [5, 8] },       // trèfle
];

const CAP = 9000;
export class Flora {
  constructor(core, nature) {
    this.core = core; this.nature = nature;
    this.u = Object.assign({}, nature.u);
    this.meshes = {};
    for (const kind of ['daisy', 'cup', 'spike', 'ball']) {
      const g = flowerGeo(kind);
      const ai = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
      const ac = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
      const ak = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
      g.setAttribute('aI', ai); g.setAttribute('aC', ac); g.setAttribute('aK', ak);
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, this.material());
      m.frustumCulled = false; m.receiveShadow = true;
      core.scene.add(m);
      this.meshes[kind] = { m, ai, ac, ak, n: 0 };
    }
    this.key = '';
    this.mapId = '';
  }
  material() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute float aPart, aR; attribute vec4 aI, aC; attribute vec3 aK;
        uniform vec2 uWind; uniform float uTime, uWindS; uniform sampler2D tField, tInter, tNoise; uniform vec3 uFO; uniform vec4 uIO;
        varying vec3 vCol; vec3 gPos; vec3 gNrm;
        ${NOISE_GLSL}`)
        .replace('#include <beginnormal_vertex>', `
          vec2 wp = aI.xy;
          vec4 F = texture2D(tField, (wp - uFO.xy) / uFO.z + 0.5);
          float alive = smoothstep(0.2, 0.45, F.r);
          float H = aK.x * alive, S = aI.z * alive;
          float y = position.y;
          // corolle : rotation propre + inclinaison vers la caméra
          vec3 lp = position;
          if (aPart > 0.5) {
            vec3 q = vec3(lp.x, lp.y - 1.0, lp.z);
            float ca = cos(aI.w), sa = sin(aI.w);
            q.xz = mat2(ca, -sa, sa, ca) * q.xz;
            float tl = 0.45 + aK.z * 0.4;
            q = vec3(q.x, q.y * cos(tl) - q.z * sin(tl), q.y * sin(tl) + q.z * cos(tl));
            lp = vec3(q.x * S, H + q.y * S, q.z * S);
          } else lp = vec3(lp.x * 1.6, y * H, lp.z);
          // vent + passage (le haut de la tige bouge, la corolle suit)
          float k = clamp(lp.y / max(H, 0.01), 0.0, 1.2); k *= k;
          float gust = smoothstep(0.38, 0.85, texture2D(tNoise, wp / 1100.0 - uWind * uTime * 0.055).r);
          float sway = sin(uTime * (1.5 + aK.y * 0.8) + aK.y * 6.2832);
          vec2 iu = (wp - uIO.xy) / uIO.z + 0.5;
          float ia = texture2D(tInter, iu).r;
          vec2 grad = vec2(texture2D(tInter, iu + vec2(uIO.w, 0.0)).r - texture2D(tInter, iu - vec2(uIO.w, 0.0)).r,
                           texture2D(tInter, iu + vec2(0.0, uIO.w)).r - texture2D(tInter, iu - vec2(0.0, uIO.w)).r);
          vec2 off = (uWind * (0.06 + gust * 0.32 + sway * 0.05) * uWindS + vec2(-uWind.y, uWind.x) * sway * 0.06 - grad / (length(grad) + 0.03) * ia * 1.1) * H;
          lp.xz += off * k;
          lp.y *= 1.0 - ia * 0.55 * k;
          gPos = vec3(wp.x, 0.0, wp.y) + lp;
          // couleurs : pétales plus clairs au bout, cœur ; tige verte
          vec3 pc = aC.rgb * (0.78 + 0.32 * aR);
          vCol = aPart < 0.5 ? vec3(0.13, 0.3, 0.08) * (0.7 + 0.5 * y) : aPart < 1.5 ? pc : coreCol(aC.a);
          vec3 objectNormal = aPart < 0.5 ? vec3(0.0, 0.6, 0.8) : vec3(0.0, 1.0, 0.25);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = gPos;');
      // couleur du cœur codée dans aC.a (index d'espèce)
      sh.vertexShader = sh.vertexShader.replace('vec3 gPos; vec3 gNrm;', `vec3 gPos; vec3 gNrm;
        vec3 coreCol(float s){
          return s < 0.5 ? vec3(1.0, 0.62, 0.05) : s < 1.5 ? vec3(0.95, 0.65, 0.1) : s < 2.5 ? vec3(0.04, 0.03, 0.04) : s < 3.5 ? vec3(0.12, 0.14, 0.45) : s < 4.5 ? vec3(0.35, 0.22, 0.6) : vec3(0.85, 0.45, 0.65); }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vCol, opacity );')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
    };
    return mat;
  }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id; this.key = '';
    const S = style(id);
    this.cols = S.flowers.cols.map(c => c.clone());
    this.dens = S.flowers.dens;
    this.sp = S.flowers.sp;
  }
  /** @param qId  profil de qualité : en « low », une fleur sur deux dans les massifs */
  update(qId) {
    const core = this.core, c = core.camT, keep = qId === 'low' ? 0.5 : 1;
    const key = this.mapId + ':' + Math.floor(c.x / 160) + ':' + Math.floor(c.z / 160) + ':' + Math.round(core.viewHX / 50) + ':' + keep;
    if (key === this.key) return;
    this.key = key;
    for (const k in this.meshes) this.meshes[k].n = 0;
    if (!this.cols || this.dens <= 0) { this.flush(); return; }
    const C = 36, hx = core.viewHX + 260, hz = core.viewHZ + 260;
    const x0 = Math.floor((c.x - hx) / C), x1 = Math.floor((c.x + hx) / C), z0 = Math.floor((c.z - hz) / C), z1 = Math.floor((c.z + hz) / C);
    const nc = this.cols.length;
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const px = (cx + 0.5) * C, pz = (cz + 0.5) * C;
      // massifs : bruit à grande échelle ; une couleur dominante par grande zone
      const patch = nFbm(px / 320 + 5.3, pz / 320 + 1.7) + (nNoise(px / 90, pz / 90) - 0.5) * 0.18;
      const inPatch = patch > 0.62 - 0.1 * this.dens;
      const single = nHash(cx * 3.1 + 0.7, cz * 1.9 + 4.1) < 0.12 * this.dens;
      if (!inPatch && !single) continue;
      const zone = Math.floor(nHash(Math.floor(px / 420) + 91.3, Math.floor(pz / 420) + 17.9) * nc);
      const cnt = inPatch ? Math.round(2 + (patch - 0.5) * 22 * this.dens) : 1;
      for (let i = 0; i < Math.min(Math.ceil(cnt * keep), 9); i++) {
        const h1 = nHash(cx * 7.3 + i * 1.37, cz * 5.1 + i * 2.91), h2 = nHash(cx * 2.9 + i * 3.7 + 11.0, cz * 8.3 + i * 0.73), h3 = nHash(cx + i * 13.1 + 3.0, cz - i * 7.7);
        const ci = h3 < 0.85 ? zone : Math.floor(h3 * 97) % nc;
        const sp = SPECIES[this.sp[ci] || 0];
        const M = this.meshes[sp.kind];
        if (M.n >= CAP) continue;
        const x = cx * C + h1 * C, z = cz * C + h2 * C;
        const j = M.n++;
        const col = this.cols[ci];
        const v = 0.88 + nHash(x * 0.37, z * 0.71) * 0.24;
        M.ai.array.set([x, z, sp.size[0] + (sp.size[1] - sp.size[0]) * h2, h1 * 6.2832], j * 4);
        M.ac.array.set([col.r * v, col.g * v, col.b * v, SPECIES.indexOf(sp)], j * 4);
        M.ak.array.set([sp.h[0] + (sp.h[1] - sp.h[0]) * h3, h1, h2 - 0.5], j * 3);
      }
    }
    this.flush();
  }
  flush() {
    for (const k in this.meshes) {
      const M = this.meshes[k];
      M.m.geometry.instanceCount = M.n;
      M.m.visible = M.n > 0;
      for (const a of [M.ai, M.ac, M.ak]) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, M.n * a.itemSize); }
    }
  }
}
