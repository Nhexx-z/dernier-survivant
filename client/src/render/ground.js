// Sol peint (texture générée par lieu) + variation à grande échelle pour casser la répétition + herbe instanciée.
import * as THREE from 'three';
import { CITY_TILE } from '../../../shared/obstacles.js';

const TS = CITY_TILE;           // taille d'une tuile de sol dans le monde (512)
const RES = 2;                  // résolution de la texture : 1024 px par tuile
const TAU = Math.PI * 2;
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rand = (a, b) => a + rnd() * (b - a);

function rrPath(g, x, y, w, h, r) {
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function wrapAt(x, y, r, fn) {
  for (const dx of [-TS, 0, TS]) for (const dy of [-TS, 0, TS]) {
    const X = x + dx, Y = y + dy;
    if (X + r > 0 && X - r < TS && Y + r > 0 && Y - r < TS) fn(X, Y);
  }
}
const blobSet = (n, sx, sy, rmin, rmax) => Array.from({ length: n }, () => [rand(-sx, sx), rand(-sy, sy), rand(rmin, rmax)]);
function paintBlobs(g, x, y, set, col, dy) {
  let r = 0;
  for (const b of set) r = Math.max(r, Math.hypot(b[0], b[1]) + b[2]);
  wrapAt(x, y, r + 4, (X, Y) => { g.fillStyle = col; for (const b of set) { g.beginPath(); g.arc(X + b[0], Y + b[1] + (dy || 0), Math.max(1, b[2]), 0, TAU); g.fill(); } });
}
const patches = (g, n, cols, sx, sy, rmin, rmax) => { for (let i = 0; i < n; i++) paintBlobs(g, rnd() * TS, rnd() * TS, blobSet(5, sx, sy, rmin, rmax), cols[i % cols.length]); };
function mounds(g, n, sx, sy, rmin, rmax, dark, light) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * TS, y = rnd() * TS, set = blobSet(4, sx, sy, rmin, rmax);
    paintBlobs(g, x, y, set, dark, 2);
    paintBlobs(g, x, y, set.map(b => [b[0], b[1], b[2] - 2]), light);
  }
}
function scatter(g, n, r, fn) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * TS, y = rnd() * TS, sd = [rnd(), rnd(), rnd(), rnd()];
    wrapAt(x, y, r, (X, Y) => fn(X, Y, sd));
  }
}
function tuft(g, X, Y, s, col) {
  g.strokeStyle = col; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(X - s, Y - s * 1.2); g.lineTo(X - s * 0.3, Y); g.lineTo(X, Y - s * 1.6); g.lineTo(X + s * 0.3, Y); g.lineTo(X + s, Y - s * 1.1); g.stroke();
}
function pebbles(g, n, fill, line) {
  scatter(g, n, 8, (X, Y, s) => {
    const rx = 2.2 + s[0] * 2.4, ry = rx * (0.6 + s[1] * 0.3);
    g.fillStyle = fill; g.strokeStyle = line; g.lineWidth = 1;
    g.beginPath(); g.ellipse(X, Y, rx, ry, s[2] * 3, 0, TAU); g.fill(); g.stroke();
  });
}
// Grain fin (évite l'aspect « aplat de couleur »)
function grain(g, amount) {
  const c = g.canvas, id = g.getImageData(0, 0, c.width, c.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const v = (rnd() - 0.5) * amount; d[i] += v; d[i + 1] += v; d[i + 2] += v * 0.8; }
  g.putImageData(id, 0, 0);
}
const PAINT = {
  prairie(g) {
    g.fillStyle = '#86c05a'; g.fillRect(0, 0, TS, TS);
    patches(g, 22, ['#7ab350', '#93cc65', '#7fba54', '#8ec45e'], 44, 28, 16, 44);
    mounds(g, 3, 22, 14, 12, 24, '#a98552', '#c29b62');
    scatter(g, 120, 10, (X, Y, s) => tuft(g, X, Y, 2.5 + s[0] * 3, '#5f9e3f'));
    scatter(g, 30, 8, (X, Y, s) => {
      g.fillStyle = ['#ffffff', '#ffe066', '#ffb3c6', '#c3a6ff'][Math.floor(s[0] * 4)];
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; g.beginPath(); g.arc(X + Math.cos(a) * 2.4, Y + Math.sin(a) * 2.4, 1.8, 0, TAU); g.fill(); }
      g.fillStyle = '#ff9f1c'; g.beginPath(); g.arc(X, Y, 1.4, 0, TAU); g.fill();
    });
    pebbles(g, 22, '#b4bcc2', '#5a6b4a');
  },
  foret(g) {
    g.fillStyle = '#4b7a36'; g.fillRect(0, 0, TS, TS);
    patches(g, 22, ['#426c30', '#56893f', '#3f682d', '#4f8239'], 46, 30, 18, 46);
    mounds(g, 4, 30, 18, 14, 26, '#5c4630', '#735a3d');
    scatter(g, 80, 10, (X, Y, s) => tuft(g, X, Y, 3 + s[0] * 4, '#335f25'));
    scatter(g, 190, 6, (X, Y, s) => {
      g.fillStyle = ['#d9822b', '#e3a33b', '#b5562a', '#9b7a33'][Math.floor(s[0] * 4)];
      g.save(); g.translate(X, Y); g.rotate(s[1] * TAU);
      g.beginPath(); g.ellipse(0, 0, 3.4 + s[2] * 1.5, 1.7 + s[2], 0, 0, TAU); g.fill();
      g.restore();
    });
    pebbles(g, 14, '#8f9a88', '#2e4a22');
  },
  desert(g) {
    g.fillStyle = '#e9c47c'; g.fillRect(0, 0, TS, TS);
    patches(g, 16, ['#f2d293', '#ddb46a', '#efcc88'], 52, 26, 22, 52);
    scatter(g, 52, 70, (X, Y, s) => {
      const L = 40 + s[0] * 60;
      g.strokeStyle = 'rgba(190,140,70,0.4)'; g.lineWidth = 2;
      g.beginPath();
      for (let k = 0; k <= 12; k++) { const t = k / 12; g.lineTo(X - L / 2 + t * L, Y + Math.sin(t * Math.PI * 2 + s[1] * 6) * 3); }
      g.stroke();
    });
    scatter(g, 8, 40, (X, Y, s) => {
      g.strokeStyle = '#c99a55'; g.lineWidth = 1.4;
      let x = X, y = Y;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += 6 + s[k % 4] * 6; y += (s[(k + 1) % 4] - 0.5) * 12; g.lineTo(x, y); }
      g.stroke();
    });
    scatter(g, 36, 8, (X, Y, s) => tuft(g, X, Y, 2.5 + s[0] * 2.5, '#b08745'));
    pebbles(g, 26, '#c9a06a', '#8a6a3c');
  },
  cimetiere(g) {
    g.fillStyle = '#56624e'; g.fillRect(0, 0, TS, TS);
    patches(g, 18, ['#4c5745', '#5f6c56', '#515d4a'], 45, 28, 18, 44);
    mounds(g, 6, 16, 8, 10, 16, '#4a3a2c', '#5e4a38');
    scatter(g, 100, 10, (X, Y, s) => tuft(g, X, Y, 3 + s[0] * 3, '#7a7c52'));
    scatter(g, 9, 10, (X, Y, s) => {
      g.save(); g.translate(X, Y); g.rotate(s[0] * TAU);
      g.strokeStyle = '#e8e2cf'; g.fillStyle = '#e8e2cf'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(-5, 0); g.lineTo(5, 0); g.stroke();
      for (const e of [-5, 5]) for (const o of [-1.3, 1.3]) { g.beginPath(); g.arc(e, o, 1.5, 0, TAU); g.fill(); }
      g.restore();
    });
    pebbles(g, 18, '#8d9088', '#3b4236');
  },
  ville(g) {
    g.fillStyle = '#a7abb3'; g.fillRect(0, 0, TS, TS);
    g.strokeStyle = '#979ba4'; g.lineWidth = 1.2;
    g.beginPath();
    for (let i = 0; i <= TS; i += 32) { g.moveTo(i, 0); g.lineTo(i, TS); g.moveTo(0, i); g.lineTo(TS, i); }
    g.stroke();
    wrapAt(0, 0, 80, (X, Y) => {
      g.fillStyle = '#7b7f88'; g.beginPath(); rrPath(g, X - 70, Y - 70, 140, 140, 18); g.fill();
      g.fillStyle = '#6fa63c'; g.beginPath(); rrPath(g, X - 62, Y - 62, 124, 124, 14); g.fill();
      g.fillStyle = '#82b84b'; g.beginPath(); g.arc(X - 20, Y - 22, 26, 0, TAU); g.arc(X + 24, Y + 18, 22, 0, TAU); g.fill();
    });
    g.fillStyle = '#c9ccd2'; g.fillRect(0, 176, TS, 160); g.fillRect(176, 0, 160, TS);
    g.strokeStyle = '#b3b6bd'; g.lineWidth = 1.2;
    g.beginPath();
    for (let i = 0; i <= TS; i += 24) {
      g.moveTo(i, 176); g.lineTo(i, 200); g.moveTo(i, 312); g.lineTo(i, 336);
      g.moveTo(176, i); g.lineTo(200, i); g.moveTo(312, i); g.lineTo(336, i);
    }
    g.stroke();
    g.fillStyle = '#585d69'; g.fillRect(0, 200, TS, 112); g.fillRect(200, 0, 112, TS);
    scatter(g, 400, 3, (X, Y) => {
      if ((Y > 202 && Y < 310) || (X > 202 && X < 310)) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(X, Y, 1.6, 1.6); }
    });
    g.strokeStyle = '#7b7f88'; g.lineWidth = 3;
    g.beginPath();
    for (const y of [200, 312]) { g.moveTo(0, y); g.lineTo(200, y); g.moveTo(312, y); g.lineTo(TS, y); }
    for (const x of [200, 312]) { g.moveTo(x, 0); g.lineTo(x, 200); g.moveTo(x, 312); g.lineTo(x, TS); }
    g.stroke();
    g.strokeStyle = '#ffd23f'; g.lineWidth = 3.5; g.setLineDash([24, 18]);
    g.beginPath(); g.moveTo(0, 256); g.lineTo(156, 256); g.moveTo(356, 256); g.lineTo(TS, 256); g.stroke();
    g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 156); g.moveTo(256, 356); g.lineTo(256, TS); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#eef0f3';
    for (let o = 206; o <= 300; o += 12) { g.fillRect(160, o, 32, 6); g.fillRect(320, o, 32, 6); g.fillRect(o, 160, 6, 32); g.fillRect(o, 320, 6, 32); }
    for (const [x, y] of [[90, 240], [420, 280], [240, 420], [280, 90]]) {
      g.fillStyle = '#4a4f5a'; g.strokeStyle = '#3a3e47'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(x - 7, y - 3); g.lineTo(x + 7, y - 3); g.moveTo(x - 7, y + 3); g.lineTo(x + 7, y + 3); g.stroke();
    }
    for (const [x, y] of [[60, 280], [450, 230], [230, 60], [280, 470]]) paintBlobs(g, x, y, blobSet(4, 10, 6, 6, 12), 'rgba(20,20,30,0.22)');
    g.strokeStyle = '#474b55'; g.lineWidth = 1.3;
    for (const [x, y] of [[120, 225], [380, 290], [225, 380], [290, 130]]) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8, y + 5); g.lineTo(x + 14, y + 2); g.lineTo(x + 22, y + 8); g.stroke();
    }
  },
};
export function paintGround(id) {
  seed = 1234 + id.length * 97;
  const c = document.createElement('canvas');
  c.width = c.height = TS * RES;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.scale(RES, RES); g.lineCap = 'round'; g.lineJoin = 'round';
  (PAINT[id] || PAINT.prairie)(g);
  g.setTransform(1, 0, 0, 1, 0, 0);
  grain(g, 10);
  return c;
}

const GROUND_S = 9000;
// Couleur de variation à grande échelle par lieu (taches plus claires / plus sombres)
const MACRO = { prairie: [0.9, 1.08], foret: [0.85, 1.1], desert: [0.92, 1.06], cimetiere: [0.85, 1.08], ville: [0.96, 1.03] };

export class Ground {
  constructor(core) {
    this.core = core;
    const geo = new THREE.PlaneGeometry(GROUND_S, GROUND_S).rotateX(-Math.PI / 2);
    this.uMacro = { value: new THREE.Vector2(0.9, 1.08) };
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, metalness: 0 });
    this.mat.onBeforeCompile = sh => {
      sh.uniforms.uMacro = this.uMacro;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWorld;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vWorld; uniform vec2 uMacro;
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          float a = fract(sin(dot(i, vec2(127.1,311.7)))*43758.5453), b = fract(sin(dot(i+vec2(1,0), vec2(127.1,311.7)))*43758.5453);
          float c = fract(sin(dot(i+vec2(0,1), vec2(127.1,311.7)))*43758.5453), d = fract(sin(dot(i+vec2(1,1), vec2(127.1,311.7)))*43758.5453);
          return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          float m = n2(vWorld / 900.0) * 0.6 + n2(vWorld / 260.0) * 0.4;
          diffuseColor.rgb *= mix(uMacro.x, uMacro.y, m);`);
    };
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.receiveShadow = true;
    core.scene.add(this.mesh);
    this.tex = {};
    this.mapId = '';
  }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    let t = this.tex[id];
    if (!t) {
      t = new THREE.CanvasTexture(paintGround(id));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.encoding = THREE.sRGBEncoding;
      t.anisotropy = Math.min(8, this.core.renderer.capabilities.getMaxAnisotropy());
      const R = GROUND_S / TS;
      t.repeat.set(R, R);
      this.tex[id] = t;
    }
    this.mat.map = t;
    this.mat.needsUpdate = true;
    const m = MACRO[id] || MACRO.prairie;
    this.uMacro.value.set(m[0], m[1]);
  }
  // Le grand plan suit la caméra ; le décalage de texture garde le sol fixe dans le monde
  update() {
    const c = this.core.camT, cx = Math.round(c.x / TS) * TS, cz = Math.round(c.z / TS) * TS, R = GROUND_S / TS;
    this.mesh.position.set(cx, 0, cz);
    if (this.mat.map) this.mat.map.offset.set(cx / TS - R / 2, -R / 2 - cz / TS);
  }
}

/* ---------- Herbe instanciée qui ondule au vent ---------- */
const GRASS = {
  prairie:   { col: [0x5f9e3f, 0x9ad065], h: 1, dens: 1 },
  foret:     { col: [0x2f5e24, 0x6aa04a], h: 1.25, dens: 1 },
  cimetiere: { col: [0x5d6448, 0x8f9466], h: 1.1, dens: 0.8 },
  desert:    { col: [0x9c7a40, 0xd2b06a], h: 0.8, dens: 0.25 },
  ville:     { col: [0x5f9e3f, 0x9ad065], h: 0.8, dens: 0 },
};
export class Grass {
  constructor(core) {
    this.core = core;
    // Une touffe = 3 brins croisés, plus foncés à la base
    const blades = [];
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI + 0.3;
      const g = new THREE.PlaneGeometry(3.2, 10, 1, 3).translate(0, 5, 0).rotateY(a);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > 9) pos.setX(i, pos.getX(i) * 0.12); else if (y > 6) pos.setX(i, pos.getX(i) * 0.55); }
      blades.push(g);
    }
    const geo = mergeGeos(blades);
    this.N = 7000;
    this.CELL = 26;
    const side = Math.ceil(Math.sqrt(this.N));
    const offs = new Float32Array(this.N * 2);
    for (let i = 0; i < this.N; i++) { offs[i * 2] = (i % side - side / 2) * this.CELL; offs[i * 2 + 1] = (Math.floor(i / side) - side / 2) * this.CELL; }
    this.half = side / 2 * this.CELL;
    const ig = new THREE.InstancedBufferGeometry().copy(geo);
    ig.instanceCount = this.N;
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(offs, 2));
    this.u = { uOrigin: { value: new THREE.Vector2() }, uTime: { value: 0 }, uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uH: { value: 1 }, uDens: { value: 1 }, uFade: { value: 900 } };
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec2 aOff; uniform vec2 uOrigin; uniform float uTime, uH, uDens, uFade; varying float vH; varying vec3 vTint;
        uniform vec3 uC0, uC1;
        float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }`)
        .replace('#include <begin_vertex>', `
          vec2 cell = floor((aOff + uOrigin) / ${this.CELL.toFixed(1)});
          vec2 wp = cell * ${this.CELL.toFixed(1)};
          float r1 = hh(cell), r2 = hh(cell + 17.3), r3 = hh(cell + 3.1);
          wp += vec2(r1, r2) * ${this.CELL.toFixed(1)};
          float keep = step(r3, uDens);
          float s = (0.6 + r2 * 0.8) * uH * keep;
          vec3 transformed = position * vec3(1.0, s, 1.0);
          float ca = cos(r1 * 6.283), sa = sin(r1 * 6.283);
          transformed.xz = mat2(ca, -sa, sa, ca) * transformed.xz;
          float bend = transformed.y / 10.0;
          float w = sin(uTime * 1.7 + wp.x * 0.012 + wp.y * 0.009) * 0.6 + sin(uTime * 3.1 + wp.x * 0.05) * 0.25;
          transformed.x += w * bend * bend * 4.0;
          transformed.z += w * bend * bend * 2.0;
          transformed.xz += wp;
          float dist = length(wp - uOrigin);
          transformed.y *= smoothstep(uFade, uFade * 0.75, dist);
          vH = bend; vTint = mix(uC0, uC1, r2 * 0.7 + bend * 0.5);`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; varying vec3 vTint;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vTint * (0.72 + 0.38 * vH), opacity );')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 geometryNormal = normal;');
    };
    this.mesh = new THREE.Mesh(ig, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false; // les brins verticaux produisent des stries d'ombre : désactivé
    core.scene.add(this.mesh);
  }
  setMap(id, quality) {
    const G = GRASS[id] || GRASS.prairie;
    this.u.uC0.value.setHex(G.col[0]); this.u.uC1.value.setHex(G.col[1]);
    this.u.uH.value = G.h;
    this.u.uDens.value = Math.min(1, G.dens * quality);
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
// Fusion simple de géométries indexées (mêmes attributs)
export function mergeGeos(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    pos.set(P.array, ov * 3); if (N) nor.set(N.array, ov * 3); if (U) uv.set(U.array, ov * 2);
    if (g.index) { for (let i = 0; i < g.index.count; i++) idx[oi + i] = g.index.array[i] + ov; oi += g.index.count; }
    else { for (let i = 0; i < P.count; i++) idx[oi + i] = ov + i; oi += P.count; }
    ov += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
