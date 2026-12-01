// Sol PBR : chaque lieu mélange trois matériaux (couleur, normales, occlusion/rugosité/hauteur) selon un bruit
// à grande échelle et la hauteur de chaque matériau (les brins d'herbe dépassent de la terre, etc.).
// La ville utilise un masque qui suit le plan des rues. Par-dessus : herbe 3D instanciée qui ondule au vent.
import * as THREE from 'three';
import { CITY_TILE } from '../../../shared/obstacles.js';
import { tex, texReady } from './assets.js';

const GROUND_S = 9000;
export const BIOME = {
  prairie:   { L: ['grass', 'dirt', 'gravel'], tile: [190, 240, 150], mix: [0.3, 0.08, 650], macro: [0.8, 1.12], dry: 0.5 },
  foret:     { L: ['forest', 'moss', 'dirt'], tile: [210, 140, 240], mix: [0.34, 0.14, 560], macro: [0.78, 1.12], dry: 0 },
  desert:    { L: ['sand', 'cracked', 'gravel'], tile: [300, 240, 150], mix: [0.34, 0.05, 900], macro: [0.9, 1.08], dry: 0 },
  cimetiere: { L: ['deadgrass', 'dirt', 'gravel'], tile: [190, 230, 150], mix: [0.34, 0.12, 560], macro: [0.8, 1.1], dry: 0.2 },
  ville:     { L: ['asphalt', 'pavers', 'grass'], tile: [256, 128, 190], city: true, macro: [0.92, 1.05], dry: 0 },
};

// Bruit de valeur + fbm (partagé par le sol et l'herbe pour que l'herbe pousse là où le sol est herbeux)
const NOISE = `
float gHash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y); }
float gFbm(vec2 p){ return gNoise(p)*0.55 + gNoise(p*2.03+7.1)*0.3 + gNoise(p*4.07+3.3)*0.15; }
`;

// Masque des rues de la ville (même plan que shared/obstacles.js) : R = asphalte, G = trottoir, B = peinture blanche, A = peinture jaune
function cityMask() {
  const S = CITY_TILE;
  const d = new Uint8Array(S * S * 4);
  const road = v => v >= 200 && v < 312, side = v => (v >= 168 && v < 200) || (v >= 312 && v < 344);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const r = road(x) || road(y), s = !r && (side(x) || side(y));
    // place pavée autour des coins (là où se trouvent les lampadaires)
    const plaza = !r && !s && Math.min(Math.hypot(x, y), Math.hypot(S - x, y), Math.hypot(x, S - y), Math.hypot(S - x, S - y)) > 999;
    d[i] = r ? 255 : 0; d[i + 1] = s || plaza ? 255 : 0; d[i + 2] = 0; d[i + 3] = 0;
    // marquages : ligne jaune centrale discontinue, passages piétons blancs
    if (r) {
      const cx = Math.abs(x - 256) < 2.5 && (y < 160 || y > 352) && (y % 42) < 24;
      const cy = Math.abs(y - 256) < 2.5 && (x < 160 || x > 352) && (x % 42) < 24;
      if (cx || cy) d[i + 3] = 255;
      const zebra = ((x >= 168 && x < 196) || (x >= 316 && x < 344)) && road(y) && ((y - 204) % 14) < 8 && y < 308;
      const zebra2 = ((y >= 168 && y < 196) || (y >= 316 && y < 344)) && road(x) && ((x - 204) % 14) < 8 && x < 308;
      if ((zebra || zebra2) && !(road(x) && road(y) && false)) d[i + 2] = 230;
      // bord de chaussée
      const edge = (road(x) && (x < 203 || x > 308) && !road(y)) || (road(y) && (y < 203 || y > 308) && !road(x));
      if (edge) d[i + 2] = Math.max(d[i + 2], 140);
    }
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

export class Ground {
  constructor(core) {
    this.core = core;
    const geo = new THREE.PlaneGeometry(GROUND_S, GROUND_S, 1, 1).rotateX(-Math.PI / 2);
    const U = this.u = {
      uMacro: { value: new THREE.Vector2(0.9, 1.08) }, uTile: { value: new THREE.Vector3(200, 200, 200) },
      uMix: { value: new THREE.Vector4(0.2, 0.05, 700, 0) }, tMask: { value: null }, uDry: { value: 0 },
    };
    for (let i = 0; i < 3; i++) for (const k of ['C', 'N', 'M']) U['t' + k + i] = { value: null };
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    this.mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vW;
        uniform sampler2D tC0, tN0, tM0, tC1, tN1, tM1, tC2, tN2, tM2, tMask;
        uniform vec3 uTile; uniform vec4 uMix; uniform vec2 uMacro; uniform float uDry;
        ${NOISE}
        vec3 gB; vec4 gM; vec2 gUV0, gUV1, gUV2; float gPaint;`)
        .replace('#include <map_fragment>', `
          gUV0 = vW / uTile.x; gUV1 = vW / uTile.y; gUV2 = vW / uTile.z;
          vec4 m0 = texture2D(tM0, gUV0), m1 = texture2D(tM1, gUV1), m2 = texture2D(tM2, gUV2);
          vec4 pm = vec4(0.0);
          if (uMix.w > 0.5) {
            pm = texture2D(tMask, vW / ${CITY_TILE.toFixed(1)});
            float b0 = pm.r, b1 = pm.g * (1.0 - pm.r);
            gB = vec3(b0, b1, max(0.0, 1.0 - b0 - b1));
          } else {
            float n1 = gFbm(vW / uMix.z), n2 = gFbm(vW / (uMix.z * 0.55) + 31.7);
            float a1 = smoothstep(1.0 - uMix.x - 0.1, 1.0 - uMix.x + 0.1, n1 + (m1.b - m0.b) * 0.3);
            float a2 = smoothstep(1.0 - uMix.y - 0.08, 1.0 - uMix.y + 0.08, n2 + (m2.b - mix(m0.b, m1.b, a1)) * 0.3);
            gB = vec3((1.0 - a1) * (1.0 - a2), a1 * (1.0 - a2), a2);
          }
          gM = m0 * gB.x + m1 * gB.y + m2 * gB.z;
          vec3 col = texture2D(tC0, gUV0).rgb * gB.x + texture2D(tC1, gUV1).rgb * gB.y + texture2D(tC2, gUV2).rgb * gB.z;
          vec3 soft = textureLod(tC0, gUV0, 4.0).rgb * gB.x + textureLod(tC1, gUV1, 4.0).rgb * gB.y + textureLod(tC2, gUV2, 4.0).rgb * gB.z;
          col = mix(col, soft, 0.45) * 1.08;
          // variation à grande échelle (casse la répétition)
          float mac = gFbm(vW / 1100.0) * 0.6 + gFbm(vW / 300.0 + 11.0) * 0.4;
          col *= mix(uMacro.x, uMacro.y, mac);
          // zones plus sèches (jaunies) sur la couche principale
          float dry = smoothstep(0.45, 0.75, gFbm(vW / 520.0 + 5.3)) * uDry * gB.x;
          col = mix(col, col * vec3(1.22, 1.08, 0.62), dry);
          gPaint = 0.0;
          if (uMix.w > 0.5) {
            float wear = smoothstep(0.25, 0.75, gFbm(vW / 18.0));
            float pw = pm.b * (0.55 + 0.45 * wear), py = pm.a * (0.55 + 0.45 * wear);
            col = mix(col, vec3(0.78, 0.78, 0.74), pw);
            col = mix(col, vec3(0.75, 0.55, 0.1), py);
            gPaint = max(pw, py);
          }
          diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(gM.g, 0.6, gPaint);')
        .replace('#include <normal_fragment_maps>', `
          vec3 tn = (texture2D(tN0, gUV0).xyz * gB.x + texture2D(tN1, gUV1).xyz * gB.y + texture2D(tN2, gUV2).xyz * gB.z) * 2.0 - 1.0;
          tn.xy *= (1.0 - gPaint * 0.7) * 0.55;
          vec3 wn = normalize(vec3(tn.x, tn.z, tn.y));
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          float gAO = mix(1.0, gM.r, 0.4);
          reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO;`);
    };
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.receiveShadow = true;
    core.scene.add(this.mesh);
    this.mapId = '';
    this.mask = null;
  }
  // Promesse résolue quand les textures du lieu sont chargées
  preload(id) {
    const B = BIOME[id] || BIOME.prairie;
    return Promise.all(B.L.flatMap(n => ['_c', '_n', '_m'].map(s => texReady(n + s))));
  }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    const B = BIOME[id] || BIOME.prairie, U = this.u;
    B.L.forEach((n, i) => { U['tC' + i].value = tex(n + '_c'); U['tN' + i].value = tex(n + '_n'); U['tM' + i].value = tex(n + '_m'); });
    U.uTile.value.set(B.tile[0], B.tile[1], B.tile[2]);
    if (B.city) { if (!this.mask) this.mask = cityMask(); U.tMask.value = this.mask; U.uMix.value.set(0, 0, 1, 1); }
    else { U.tMask.value = null; U.uMix.value.set(B.mix[0], B.mix[1], B.mix[2], 0); }
    U.uMacro.value.set(B.macro[0], B.macro[1]);
    U.uDry.value = B.dry || 0;
  }
  update() {
    const c = this.core.camT;
    this.mesh.position.set(Math.round(c.x / 512) * 512, 0, Math.round(c.z / 512) * 512);
  }
}

/* ---------- Herbe 3D instanciée : touffes de brins courbes qui ondulent au vent ---------- */
const GRASS = {
  prairie:   { tex: 'grass', tile: 190, tint: 0x9db44c, h: 1, dens: 0.85 },
  foret:     { tex: 'moss', tile: 140, tint: 0x6d8f35, h: 1.25, dens: 0.5 },
  cimetiere: { tex: 'deadgrass', tile: 190, tint: 0xa89a6a, h: 1.1, dens: 0.75 },
  desert:    { tex: 'deadgrass', tile: 190, tint: 0xc0a46a, h: 0.8, dens: 0.16 },
  ville:     { tex: 'grass', tile: 190, tint: 0x9db44c, h: 0.8, dens: 0 },
};
function bladeClump() {
  const pos = [], idx = [], hgt = [];
  const blades = 6, seg = 4;
  for (let b = 0; b < blades; b++) {
    const a = b / blades * Math.PI * 2 + Math.random() * 0.8, r = Math.random() * 3;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
    const yaw = Math.random() * Math.PI * 2, lean = 0.25 + Math.random() * 0.45;
    const H = 9 + Math.random() * 7, W = 1.1 + Math.random() * 0.6;
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const base = pos.length / 3;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg, w = W * (1 - t * 0.92);
      const bend = lean * t * t * H;
      const cx = ox + dx * bend, cz = oz + dz * bend, cy = H * t * (1 - lean * 0.25 * t);
      // le plat du brin est perpendiculaire à sa direction de courbure
      pos.push(cx - dz * w, cy, cz + dx * w, cx + dz * w, cy, cz - dx * w);
      hgt.push(t, t);
    }
    for (let s = 0; s < seg; s++) {
      const i = base + s * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hgt, 1));
  g.setIndex(idx);
  return g;
}
export class Grass {
  constructor(core) {
    this.core = core;
    const geo = bladeClump();
    this.N = 16000;
    this.CELL = 17;
    const side = Math.ceil(Math.sqrt(this.N));
    const offs = new Float32Array(this.N * 2);
    // ordre mélangé : réduire le nombre d'instances (qualité basse) éclaircit l'herbe partout de façon uniforme
    const order = Array.from({ length: this.N }, (_, i) => i);
    for (let i = this.N - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    order.forEach((k, i) => { offs[i * 2] = (k % side - side / 2) * this.CELL; offs[i * 2 + 1] = (Math.floor(k / side) - side / 2) * this.CELL; });
    this.half = side / 2 * this.CELL;
    const ig = new THREE.InstancedBufferGeometry().copy(geo);
    ig.instanceCount = this.N;
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(offs, 2));
    this.u = { uOrigin: { value: new THREE.Vector2() }, uTime: { value: 0 }, uTint: { value: new THREE.Color() }, tG: { value: null }, uTileG: { value: 190 }, uH: { value: 1 }, uDens: { value: 1 }, uFade: { value: 900 }, uMix: { value: new THREE.Vector4() } };
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec2 aOff; attribute float aH; uniform vec2 uOrigin; uniform float uTime, uH, uDens, uFade; uniform vec4 uMix;
        varying float vH; varying vec3 vTint; uniform vec3 uTint; uniform sampler2D tG; uniform float uTileG;
        ${NOISE}`)
        .replace('#include <begin_vertex>', `
          vec2 cell = floor((aOff + uOrigin) / ${this.CELL.toFixed(1)});
          vec2 wp = cell * ${this.CELL.toFixed(1)};
          float r1 = gHash(cell), r2 = gHash(cell + 17.3), r3 = gHash(cell + 3.1);
          wp += vec2(r1, r2) * ${this.CELL.toFixed(1)};
          // pas d'herbe sur la terre / le gravier du sol
          float n1 = gFbm(wp / uMix.z), n2 = gFbm(wp / (uMix.z * 0.55) + 31.7);
          float soil = max(smoothstep(1.0 - uMix.x - 0.14, 1.0 - uMix.x + 0.02, n1), smoothstep(1.0 - uMix.y - 0.1, 1.0 - uMix.y, n2));
          float patchy = smoothstep(0.3, 0.62, gFbm(wp / 160.0 + 4.0));
          float keep = step(r3, uDens * (1.0 - soil) * (0.25 + 0.75 * patchy));
          float s = (0.55 + r2 * 0.8) * uH * keep;
          vec3 transformed = position * vec3(1.0, s, 1.0) * (0.8 + r1 * 0.4);
          float ca = cos(r1 * 6.283), sa = sin(r1 * 6.283);
          transformed.xz = mat2(ca, -sa, sa, ca) * transformed.xz;
          float bend = aH * aH;
          float gust = gFbm(wp * 0.004 + vec2(uTime * 0.25, uTime * 0.1));
          float w = sin(uTime * 1.6 + wp.x * 0.012 + wp.y * 0.009) * 0.5 + gust * 1.2 - 0.3;
          transformed.x += w * bend * 5.0;
          transformed.z += w * bend * 2.5;
          transformed.xz += wp;
          float dist = length(wp - uOrigin);
          transformed.y *= smoothstep(uFade, uFade * 0.7, dist);
          vec3 gc = textureLod(tG, wp / uTileG, 2.0).rgb;
          vH = aH; vTint = mix(gc * 1.08, uTint * (0.85 + r3 * 0.3), 0.18 + 0.42 * aH);`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; varying vec3 vTint;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vTint * (0.78 + 0.3 * vH), opacity );')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
    };
    this.mesh = new THREE.Mesh(ig, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    core.scene.add(this.mesh);
  }
  setMap(id, quality) {
    const G = GRASS[id] || GRASS.prairie, B = BIOME[id] || BIOME.prairie;
    this.u.uTint.value.setHex(G.tint); this.u.tG.value = tex(G.tex + '_c'); this.u.uTileG.value = G.tile;
    this.u.uH.value = G.h;
    this.u.uDens.value = G.dens;
    if (B.mix) this.u.uMix.value.set(B.mix[0], B.mix[1], B.mix[2], 0); else this.u.uMix.value.set(0, 0, 1, 0);
    this.mesh.visible = G.dens * quality > 0.01;
    this.mesh.geometry.instanceCount = Math.min(this.N, Math.round(this.N * Math.min(1, Math.max(0.4, quality))));
  }
  update(ts) {
    const c = this.core.camT;
    this.u.uOrigin.value.set(c.x, c.z);
    this.u.uTime.value = ts;
    this.u.uFade.value = this.half * 0.95;
  }
}
