// Nature vivante : champ de végétation calculé sur le GPU autour de la caméra, herbe en brins individuels,
// réaction de l'herbe au passage des personnages (empreintes qui se relèvent), vent en rafales.
//
//  • tField  : pour chaque point du sol (4 unités / texel) → densité d'herbe, hautes herbes, teinte, terre (chemins).
//  • tProp   : empreinte des décors (rochers, arbres…) → pas d'herbe dedans, herbe haute et ombre douce autour.
//  • tInter  : « écrasement » de l'herbe par les personnages ; s'estompe peu à peu (l'herbe se relève).
//  • tNoise  : bruits tuilables précalculés (vent, coups de pinceau du sol), une seule lecture au lieu de calculs.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { style } from './style.js';

/* ---------- GLSL partagé ---------- */
export const NOISE_GLSL = `
float nHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float nNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(nHash(i), nHash(i + vec2(1.0, 0.0)), u.x), mix(nHash(i + vec2(0.0, 1.0)), nHash(i + vec2(1.0, 1.0)), u.x), u.y); }
float nFbm(vec2 p){ return nNoise(p) * 0.5 + nNoise(p * 2.03 + 7.1) * 0.3 + nNoise(p * 4.11 + 3.3) * 0.2; }
`;

// Bruit de valeur tuilable (JS) pour la texture de bruit
function tileNoise(N, period, seed) {
  const P = period, g = new Float32Array(P * P);
  let s = seed * 9301 + 49297;
  for (let i = 0; i < P * P; i++) { s = (s * 9301 + 49297) % 233280; g[i] = s / 233280; }
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / N * P, fy = y / N * P, ix = Math.floor(fx), iy = Math.floor(fy);
    let ux = fx - ix, uy = fy - iy; ux = ux * ux * (3 - 2 * ux); uy = uy * uy * (3 - 2 * uy);
    const a = g[(iy % P) * P + ix % P], b = g[(iy % P) * P + (ix + 1) % P], c = g[((iy + 1) % P) * P + ix % P], d = g[((iy + 1) % P) * P + (ix + 1) % P];
    out[y * N + x] = (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  }
  return out;
}
function noiseTexture() {
  const N = 256, data = new Uint8Array(N * N * 4);
  const oct = (base, seed) => {
    const a = tileNoise(N, base, seed), b = tileNoise(N, base * 2, seed + 1), c = tileNoise(N, base * 4, seed + 2), d = tileNoise(N, base * 8, seed + 3);
    return a.map((v, i) => v * 0.5 + b[i] * 0.27 + c[i] * 0.15 + d[i] * 0.08);
  };
  const ch = [oct(4, 1), oct(6, 11), oct(8, 21), oct(16, 31)];
  // étirement du contraste (les fbm sont resserrés autour de 0,5)
  for (const a of ch) { let lo = 1, hi = 0; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo); }
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 4; k++) data[i * 4 + k] = Math.round(ch[k][i] * 255);
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const rt = n => new THREE.WebGLRenderTarget(n, n, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false });

// Types de décors : rayon de l'empreinte au sol (× échelle), anneau d'herbe haute, terre autour du pied
const FOOT = {
  rock: [1.25, 0.35, 0], sandrock: [1.2, 0.3, 0], tree: [0.7, 0.6, 1], pine: [0.8, 0.5, 1], deadtree: [0.7, 0.3, 1], stump: [1.0, 0.7, 0.8],
  log: [1.3, 0.8, 0.3], bush: [1.0, 0.25, 0], fern: [0.5, 0.3, 0], mushroom: [0.5, 0.3, 0], crate: [1.2, 0.5, 0], barrel: [1.0, 0.4, 0],
  grave: [1.1, 0.6, 0.6], cross: [0.9, 0.5, 0.5], coffin: [1.4, 0.4, 0.5], pumpkin: [1.0, 0.4, 0], cactus: [0.9, 0.3, 0], skull: [0.8, 0.2, 0],
  drybush: [0.6, 0.2, 0], tumbleweed: [0.5, 0, 0], lamp: [0.8, 0.3, 0], hydrant: [0.8, 0.3, 0], trash: [1, 0.3, 0], dumpster: [1.6, 0.3, 0],
  car: [1.8, 0.2, 0], carB: [1.8, 0.2, 0], carC: [1.8, 0.2, 0], cone: [0.5, 0, 0],
};
const BASE_R = { rock: 19, sandrock: 21, tree: 18, pine: 18, deadtree: 15, stump: 13, log: 16, bush: 26, fern: 18, mushroom: 10, crate: 14, barrel: 11, grave: 14, cross: 10, coffin: 16, pumpkin: 10, cactus: 11, skull: 10, drybush: 14, tumbleweed: 10, lamp: 6, hydrant: 7, trash: 10, dumpster: 26, car: 26, carB: 26, carC: 26, cone: 6 };

export class Nature {
  constructor(core) {
    this.core = core;
    this.noise = noiseTexture();
    this.FS = 2048; this.FN = 512;       // champ : 2048 unités, 4 unités par texel
    this.PS = 2560; this.PN = 512;       // empreintes des décors
    this.IS = 1536; this.IN = 512;       // écrasement de l'herbe : 3 unités par texel
    this.field = rt(this.FN);
    this.prop = rt(this.PN);
    this.inter = [rt(this.IN), rt(this.IN)]; this.ii = 0;
    this.fO = new THREE.Vector2(1e9, 1e9); this.pO = new THREE.Vector2(); this.iO = new THREE.Vector2(); this.iPrev = new THREE.Vector2();
    this.dirty = true;
    this.cityMask = null;
    this.u = {
      tField: { value: this.field.texture }, uFO: { value: new THREE.Vector3(0, 0, this.FS) },
      tProp: { value: this.prop.texture }, uPO: { value: new THREE.Vector3(0, 0, this.PS) },
      tInter: { value: this.inter[0].texture }, uIO: { value: new THREE.Vector4(0, 0, this.IS, 1 / this.IN) },
      tNoise: { value: this.noise }, uTime: { value: 0 },
      uWind: { value: new THREE.Vector2(1, 0.3).normalize() }, uWindS: { value: 1 },
    };
    // Passe « champ » : végétation procédurale + chemins + empreintes des décors
    this.fieldU = {
      uO: { value: new THREE.Vector2() }, uS: { value: this.FS }, uG: { value: new THREE.Vector4(1, 0.5, 0.2, 1) },
      uCity: { value: 0 }, tCity: { value: null }, tProp: this.u.tProp, uPO: this.u.uPO,
    };
    this.fieldQ = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.fieldU, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform vec2 uO; uniform float uS; uniform vec4 uG; uniform float uCity; uniform sampler2D tCity, tProp; uniform vec3 uPO; varying vec2 vUv;
        ${NOISE_GLSL}
        float pathMask(vec2 p){
          vec2 q = p / 1500.0;
          q += (vec2(nFbm(q * 2.1 + 3.1), nFbm(q * 2.1 + 9.4)) - 0.5) * 0.9;
          float n = nFbm(q * 1.6) + (nNoise(p / 16.0) - 0.5) * 0.008;
          float w = 0.032 * (0.6 + 0.8 * nNoise(p / 420.0));
          return 1.0 - smoothstep(w * 0.5, w, abs(n - 0.5));
        }
        void main(){
          vec2 p = uO + (vUv - 0.5) * uS;
          float big = nFbm(p / 700.0 + 13.0), mid = nFbm(p / 190.0 + 5.0), small = nNoise(p / 40.0);
          float path = uG.w > 0.0 ? pathMask(p) : 0.0;
          float bare = smoothstep(0.66, 0.74, nFbm(p / 260.0 + 21.0) + small * 0.1 - 0.05) * uG.z;
          float dens = uG.x * mix(0.5, 1.0, smoothstep(0.3, 0.7, big)) * mix(0.7, 1.0, smoothstep(0.2, 0.6, mid));
          float tall = smoothstep(0.6, 0.72, nFbm(p / 300.0 + 41.0) + small * 0.08) * uG.y;
          float hue = nFbm(p / 240.0 + 77.0) * 0.55 + nFbm(p / 900.0 + 31.0) * 0.45;
          if (uCity > 0.5) {
            vec4 cm = texture2D(tCity, p / 512.0);
            float zone = (1.0 - cm.r) * (1.0 - cm.g);
            // herbes folles le long des bordures et dans les fissures
            float weeds = cm.g * (1.0 - cm.r) * smoothstep(0.7, 0.85, nNoise(p / 14.0)) * 0.6;
            dens *= max(zone, weeds); tall *= zone; bare = 0.0;
          }
          vec4 pr = texture2D(tProp, (p - uPO.xy) / uPO.z + 0.5);
          float dirt = max(max(path, bare), pr.b);
          dens *= (1.0 - smoothstep(0.12, 0.55, dirt)) * (1.0 - pr.r);
          // herbe plus haute au pied des rochers et le long des chemins
          tall = max(tall, pr.g * 0.85 * (1.0 - pr.r));
          tall = max(tall, smoothstep(0.0, 0.25, path) * (1.0 - smoothstep(0.25, 0.5, path)) * 0.6 * uG.y);
          gl_FragColor = vec4(dens, tall, hue, dirt);
        }`,
    }));
    // Empreintes des décors : disques (max) — R pied, G anneau, B terre
    this.propMax = 600;
    const pg = new THREE.InstancedBufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    pg.setIndex([0, 1, 2, 0, 2, 3]);
    this.propData = new Float32Array(this.propMax * 4); this.propData2 = new Float32Array(this.propMax * 4);
    pg.setAttribute('aP', new THREE.InstancedBufferAttribute(this.propData, 4));
    pg.setAttribute('aQ', new THREE.InstancedBufferAttribute(this.propData2, 4));
    pg.instanceCount = 0;
    this.propU = { uPO: this.u.uPO };
    const maxBlend = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false };
    this.propMesh = new THREE.Mesh(pg, new THREE.ShaderMaterial(Object.assign({
      uniforms: this.propU,
      vertexShader: `attribute vec4 aP; attribute vec4 aQ; uniform vec3 uPO; varying vec2 vL; varying vec4 vQ; varying float vR;
        void main(){ float R = aP.z * max(2.2, 1.0 + aQ.z * 1.2); vL = position.xy * R; vR = aP.z; vQ = aQ;
          vec2 w = aP.xy + position.xy * R; gl_Position = vec4((w - uPO.xy) / uPO.z * 2.0, 0.0, 1.0); }`,
      fragmentShader: `varying vec2 vL; varying vec4 vQ; varying float vR;
        void main(){ float d = length(vL) / vR;
          float foot = 1.0 - smoothstep(0.75, 1.0, d);
          float ring = (1.0 - smoothstep(1.0, 2.1, d)) * vQ.y;
          float soil = (1.0 - smoothstep(1.0 + vQ.z * 0.6, 1.0 + vQ.z * 1.2, d)) * vQ.z;
          gl_FragColor = vec4(foot * vQ.x, ring, soil, 1.0); }`,
    }, maxBlend)));
    this.propMesh.frustumCulled = false;
    this.propScene = new THREE.Scene(); this.propScene.add(this.propMesh);
    // Écrasement de l'herbe : atténuation de l'image précédente (décalée si la caméra bouge) + disques des personnages
    this.decayU = { tPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uK: { value: 0.96 }, uSub: { value: 0.003 } };
    this.decayQ = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.decayU, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tPrev; uniform vec2 uShift; uniform float uK, uSub; varying vec2 vUv;
        void main(){ vec2 uv = vUv + uShift; float v = 0.0;
          if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) v = texture2D(tPrev, uv).r;
          gl_FragColor = vec4(max(v * uK - uSub, 0.0), 0.0, 0.0, 1.0); }`,
    }));
    this.moveMax = 700;
    const mg = new THREE.InstancedBufferGeometry();
    mg.setAttribute('position', pg.getAttribute('position')); mg.setIndex([0, 1, 2, 0, 2, 3]);
    this.moveData = new Float32Array(this.moveMax * 4);
    this.moveAttr = new THREE.InstancedBufferAttribute(this.moveData, 4); this.moveAttr.setUsage(THREE.DynamicDrawUsage);
    mg.setAttribute('aP', this.moveAttr);
    mg.instanceCount = 0;
    this.moveU = { uIO: this.u.uIO };
    this.moveMesh = new THREE.Mesh(mg, new THREE.ShaderMaterial(Object.assign({
      uniforms: this.moveU,
      vertexShader: `attribute vec4 aP; uniform vec4 uIO; varying vec2 vL; varying float vS;
        void main(){ vL = position.xy; vS = aP.w; vec2 w = aP.xy + position.xy * aP.z; gl_Position = vec4((w - uIO.xy) / uIO.z * 2.0, 0.0, 1.0); }`,
      fragmentShader: `varying vec2 vL; varying float vS;
        void main(){ float d = length(vL); float a = clamp(1.0 - d, 0.0, 1.0); a = sqrt(a) * vS; gl_FragColor = vec4(a, 0.0, 0.0, 1.0); }`,
    }, maxBlend)));
    this.moveMesh.frustumCulled = false;
    this.moveScene = new THREE.Scene(); this.moveScene.add(this.moveMesh);
    this.cam = new THREE.Camera();
    this.mapId = '';
    this.clear();
  }
  clear() {
    const r = this.core.renderer, prev = r.getRenderTarget();
    for (const t of [this.prop, ...this.inter]) { r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(); }
    r.setRenderTarget(prev);
  }
  setCityMask(t) { this.cityMask = t; }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    const S = style(id), G = S.grass;
    this.fieldU.uG.value.set(G.dens, G.tall, G.bare, G.path);
    this.fieldU.uCity.value = id === 'ville' ? 1 : 0;
    this.fieldU.tCity.value = this.cityMask;
    this.u.uWind.value.set(S.wind[0], S.wind[1]).normalize();
    this.u.uWindS.value = S.windStr;
    this.dirty = true;
  }
  /** Décors visibles (liste de {kind, x, y, sc}) : redessine leurs empreintes. */
  setProps(list, ox, oz) {
    const n = Math.min(this.propMax, list.length);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const p = list[i], f = FOOT[p.kind];
      if (!f) continue;
      const r = (BASE_R[p.kind] || 14) * p.sc * f[0];
      this.propData[k * 4] = p.x; this.propData[k * 4 + 1] = p.y; this.propData[k * 4 + 2] = r; this.propData[k * 4 + 3] = 0;
      this.propData2[k * 4] = 1; this.propData2[k * 4 + 1] = f[1]; this.propData2[k * 4 + 2] = f[2]; this.propData2[k * 4 + 3] = 0;
      k++;
    }
    const g = this.propMesh.geometry;
    g.instanceCount = k;
    g.getAttribute('aP').needsUpdate = true; g.getAttribute('aQ').needsUpdate = true;
    this.pO.set(ox, oz);
    this.u.uPO.value.set(ox, oz, this.PS);
    const r = this.core.renderer, prev = r.getRenderTarget();
    r.setRenderTarget(this.prop); r.setClearColor(0x000000, 0); r.clear();
    if (k) r.render(this.propScene, this.cam);
    r.setRenderTarget(prev);
    this.dirty = true;
  }
  /**
   * @param movers tableau plat [x, z, rayon, force, …] des personnages qui marchent dans l'herbe
   */
  update(ts, dt, movers, nMovers) {
    const core = this.core, r = core.renderer, prev = r.getRenderTarget();
    this.u.uTime.value = ts;
    // Champ : recalculé quand la caméra s'éloigne de plus de 64 unités du centre
    const c = core.camT, sx = Math.round(c.x / 64) * 64, sz = Math.round(c.z / 64) * 64;
    if (this.dirty || sx !== this.fO.x || sz !== this.fO.y) {
      this.dirty = false;
      this.fO.set(sx, sz);
      this.fieldU.uO.value.set(sx, sz);
      this.u.uFO.value.set(sx, sz, this.FS);
      r.setRenderTarget(this.field);
      this.fieldQ.render(r);
    }
    // Écrasement : origine alignée sur les texels (pas de flou quand la caméra glisse)
    const tx = this.IS / this.IN, ix = Math.round(c.x / tx) * tx, iz = Math.round(c.z / tx) * tx;
    const src = this.inter[this.ii], dst = this.inter[1 - this.ii];
    this.decayU.tPrev.value = src.texture;
    this.decayU.uShift.value.set((ix - this.iPrev.x) / this.IS, (iz - this.iPrev.y) / this.IS);
    this.iPrev.set(ix, iz);
    const k = Math.min(dt, 0.1);
    this.decayU.uK.value = Math.exp(-k * 1.6); this.decayU.uSub.value = k * 0.22;
    r.setRenderTarget(dst);
    this.decayQ.render(r);
    this.u.uIO.value.set(ix, iz, this.IS, 1 / this.IN);
    const n = Math.min(this.moveMax, nMovers || 0);
    if (n) {
      this.moveData.set(movers.subarray ? movers.subarray(0, n * 4) : movers.slice(0, n * 4));
      this.moveAttr.needsUpdate = true; this.moveAttr.addUpdateRange(0, n * 4);
      this.moveMesh.geometry.instanceCount = n;
      r.render(this.moveScene, this.cam);
    }
    this.ii = 1 - this.ii;
    this.u.tInter.value = dst.texture;
    r.setRenderTarget(prev);
  }
}

/* ---------- Herbe : touffes de brins individuels générées sur le GPU ---------- */
const GRASS_Q = {
  low: { cell: 13, blades: 3, seg: 2 }, medium: { cell: 10.5, blades: 6, seg: 3 },
  high: { cell: 9.5, blades: 8, seg: 4 }, ultra: { cell: 8.5, blades: 9, seg: 4 },
};
function clumpGeometry(B, S) {
  const bl = [], idx = [];
  for (let b = 0; b < B; b++) {
    const base = bl.length / 3;
    for (let s = 0; s < S; s++) { const t = s / S; bl.push(b, t, -1, b, t, 1); }
    bl.push(b, 1, 0);
    for (let s = 0; s < S - 1; s++) { const i = base + s * 2; idx.push(i, i + 1, i + 3, i, i + 3, i + 2); }
    const i = base + (S - 1) * 2; idx.push(i, i + 1, i + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('aBl', new THREE.Float32BufferAttribute(bl, 3));
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(bl.length), 3));
  g.setIndex(idx);
  return g;
}

export class Grass {
  constructor(core, nature) {
    this.core = core; this.nature = nature;
    this.u = Object.assign({}, nature.u, {
      uOrigin: { value: new THREE.Vector2() }, uCell: { value: 10 }, uH: { value: 1 }, uFade: { value: new THREE.Vector2(800, 600) },
      uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uC3: { value: new THREE.Color() }, uC4: { value: new THREE.Color() },
      uDry: { value: 0 }, uDryC: { value: new THREE.Color(0xd8c07a) },
    });
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec3 aBl; attribute vec2 aOff;
        uniform vec2 uOrigin, uWind, uFade; uniform float uTime, uCell, uH, uWindS, uDry;
        uniform sampler2D tField, tInter, tNoise; uniform vec3 uFO; uniform vec4 uIO;
        uniform vec3 uC0, uC1, uC2, uC3, uC4, uDryC;
        varying vec3 vCol;
        vec3 gPos;
        ${NOISE_GLSL}`)
        .replace('#include <beginnormal_vertex>', `
          vec2 cell = floor((aOff + uOrigin) / uCell);
          float h1 = nHash(cell), h2 = nHash(cell + 17.31);
          vec2 cp = (cell + vec2(h1, h2)) * uCell;
          vec4 F = texture2D(tField, (cp - uFO.xy) / uFO.z + 0.5);
          float bi = aBl.x;
          vec2 bs = cell * 1.731 + bi * vec2(7.13, 3.71);
          float b1 = nHash(bs), b2 = nHash(bs + 11.1), b3 = nHash(bs + 23.7), b4 = nHash(bs + 37.3), b5 = nHash(bs + 51.9);
          float tall = F.g * step(0.3, b5 + F.g * 0.6);
          // les touffes s'éclaircissent avec la densité (on retire des brins, pas des touffes entières)
          float keep = step(b1, F.r * 1.12);
          float ang = b2 * 6.2832;
          vec2 dir = vec2(cos(ang), sin(ang));
          vec2 bp = cp + dir * (sqrt(b3) * mix(3.2, 6.5, tall) + 0.3);
          float H = uH * mix(8.0, 15.5, b4) * mix(1.0, 2.15, tall) * mix(0.7, 1.0, F.r) * keep;
          H *= smoothstep(uFade.x, uFade.x * 0.9, abs(cp.x - uOrigin.x)) * smoothstep(uFade.y, uFade.y * 0.9, abs(cp.y - uOrigin.y));
          float W = mix(1.5, 2.5, b5) * mix(1.0, 1.15, tall);
          vec2 face = normalize(dir + (vec2(b4, b5) - 0.5) * 1.4);
          float lean = mix(0.12, 0.55, b3);
          // vent : rafales qui traversent le champ + balancement propre à chaque brin
          float gust = smoothstep(0.38, 0.85, texture2D(tNoise, bp / 1100.0 - uWind * uTime * 0.055).r);
          float sway = sin(uTime * (1.2 + b1 * 0.9) + b2 * 6.2832 + dot(bp, uWind) * 0.012);
          vec2 wind = uWind * (0.08 + gust * 0.5 + sway * 0.05) * uWindS + vec2(-uWind.y, uWind.x) * sway * 0.07;
          // passage des personnages : les brins s'écartent et se couchent, puis se relèvent
          vec2 iu = (cp - uIO.xy) / uIO.z + 0.5;
          float ia = texture2D(tInter, iu).r;
          vec2 grad = vec2(texture2D(tInter, iu + vec2(uIO.w, 0.0)).r - texture2D(tInter, iu - vec2(uIO.w, 0.0)).r,
                           texture2D(tInter, iu + vec2(0.0, uIO.w)).r - texture2D(tInter, iu - vec2(0.0, uIO.w)).r);
          vec2 push = -grad / (length(grad) + 0.03) * ia;
          vec2 tip = face * lean * (1.0 - ia * 0.5) + wind * (1.0 - ia * 0.6) + push * 1.3;
          float tl = length(tip);
          if (tl > 1.1) { tip *= 1.1 / tl; tl = 1.1; }
          float t = aBl.y;
          vec2 side = vec2(-face.y, face.x);
          float w = W * (1.0 - t * t) * (1.0 - 0.25 * t);
          float Y = H * sqrt(max(1.0 - tl * tl * 0.78, 0.06));
          gPos = vec3(bp.x, Y * t, bp.y);
          gPos.xz += tip * H * t * t + side * w * aBl.z * 0.5;
          // couleur : racine sombre → pointe claire ; plaques chaudes / fraîches ; reflets des rafales
          float hue = F.b;
          vec3 tipC = mix(uC2, uC3, smoothstep(0.52, 0.7, hue) * 0.85);
          tipC = mix(tipC, uC4, smoothstep(0.47, 0.3, hue) * 0.85);
          tipC *= 0.84 + 0.3 * b4;
          tipC = mix(tipC, uDryC, uDry * smoothstep(0.55, 0.95, b1 * 0.6 + hue * 0.6));
          vec3 col = mix(uC0, uC1, smoothstep(0.05, 0.6, t));
          col = mix(col, tipC, smoothstep(0.45, 1.0, t));
          col *= 0.82 + 0.3 * nHash(cell + 5.7);
          col = mix(col, col * vec3(1.1, 1.02, 0.78), tall * 0.45 * t);
          col *= 1.0 + gust * 0.2 * t * uWindS;
          col *= 1.0 - ia * 0.16;
          vCol = col;
          vec3 objectNormal = normalize(vec3(tip.x * 0.35 + side.x * aBl.z * 0.2, 1.0, tip.y * 0.35 + side.y * aBl.z * 0.2));`)
        .replace('#include <begin_vertex>', 'vec3 transformed = gPos;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vCol, opacity );')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
    };
    this.mat = mat;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    core.scene.add(this.mesh);
    this.layoutKey = '';
  }
  // Grille de touffes couvrant la vue (reconstruite si la qualité ou la taille de la vue change)
  layout(qId) {
    const Q = GRASS_Q[qId] || GRASS_Q.high, core = this.core;
    const hx = core.viewHX + 70, hz = core.viewHZ + 70;
    const key = qId + ':' + Math.round(hx / 50) + ':' + Math.round(hz / 50);
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    const nx = Math.ceil(hx * 2 / Q.cell), nz = Math.ceil(hz * 2 / Q.cell);
    const g = clumpGeometry(Q.blades, Q.seg);
    const off = new Float32Array(nx * nz * 2);
    let k = 0;
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { off[k++] = (x - nx / 2) * Q.cell; off[k++] = (z - nz / 2) * Q.cell; }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = nx * nz;
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.u.uCell.value = Q.cell;
    this.u.uFade.value.set(nx / 2 * Q.cell - Q.cell, nz / 2 * Q.cell - Q.cell);
  }
  setMap(id) {
    const S = style(id), G = S.grass;
    G.col.forEach((c, i) => this.u['uC' + i].value.copy(c));
    this.u.uH.value = G.h;
    this.u.uDry.value = G.dry;
    this.u.uDryC.value.copy(S.ground[3]).lerp(new THREE.Color(1, 0.9, 0.6), 0.35);
    this.mesh.visible = G.dens > 0.01;
  }
  update(qId) {
    this.layout(qId);
    const c = this.core.camT;
    this.u.uOrigin.value.set(c.x, c.z);
  }
}
