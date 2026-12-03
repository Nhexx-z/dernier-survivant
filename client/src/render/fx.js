// Effets visuels côté client. Ils naissent des événements de la simulation (solo) ou du serveur (en ligne).
// Purement cosmétiques : aucun effet sur la partie.
import * as THREE from 'three';
import { Rng } from '../../../shared/rng.js';

const TAU = Math.PI * 2;
const rng = new Rng(Date.now() & 0xffff);
const rand = (a, b) => rng.range(a, b);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function radialTex(size, stops) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
function splatTex(col, seed) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = new Rng(seed);
  g.translate(64, 64); g.fillStyle = col;
  const n = 12, pts = [];
  for (let i = 0; i < n; i++) { const a = i / n * TAU, rr = 26 + r.next() * 20; pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const p0 = pts[i], p1 = pts[(i + 1) % n], mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
    if (i === 0) g.moveTo(mx, my); else g.quadraticCurveTo(p0[0], p0[1], mx, my);
  }
  g.quadraticCurveTo(pts[0][0], pts[0][1], (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
  g.fill();
  for (let i = 0; i < 8; i++) { const a = r.next() * TAU, d = 44 + r.next() * 14; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 3 + r.next() * 5, 0, TAU); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.ellipse(-8, -10, 10, 6, -0.5, 0, TAU); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Particules réalistes : sprites doux (feu additif, fumée) toujours face à la caméra
function softTex(kind) {
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  const r0 = new Rng(kind === 'fire' ? 7 : 13);
  const blobs = Array.from({ length: 14 }, () => [r0.range(0.25, 0.75) * N, r0.range(0.25, 0.75) * N, r0.range(0.12, 0.3) * N]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x - N / 2) / (N / 2), dy = (y - N / 2) / (N / 2), rr = Math.sqrt(dx * dx + dy * dy);
    let v = 0;
    for (const [bx, by, br] of blobs) { const q = Math.hypot(x - bx, y - by) / br; v += Math.max(0, 1 - q * q); }
    v = Math.min(1, v * 0.55) * Math.max(0, 1 - rr * rr);
    const i = (y * N + x) * 4;
    if (kind === 'fire') { const core = Math.max(0, 1 - rr * 1.6); d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = Math.round(255 * Math.min(1, v * 0.8 + core * 0.7)); }
    else { const sh = 200 + 55 * v; d[i] = sh; d[i + 1] = sh; d[i + 2] = sh; d[i + 3] = Math.round(255 * v * 0.9); }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function billboard(mat) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `
      vec3 bbC = vec3(instanceMatrix[3]); float bbS = length(vec3(instanceMatrix[0]));
      vec4 mvPosition = modelViewMatrix * vec4(bbC, 1.0);
      mvPosition.xy += position.xy * bbS * 2.0;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return mat;
}
const F_Y = new THREE.Color(0.95, 0.72, 0.22), F_O = new THREE.Color(0.95, 0.42, 0.06), F_R = new THREE.Color(0.8, 0.16, 0.04), F_S = new THREE.Color(0.3, 0.27, 0.28);
const FC = new THREE.Color();
function flameCol(k) {
  if (k < 0.3) FC.copy(F_Y).lerp(F_O, k / 0.3);
  else if (k < 0.7) FC.copy(F_O).lerp(F_R, (k - 0.3) / 0.4);
  else FC.copy(F_R).lerp(F_S, Math.min(1, (k - 0.7) / 0.3));
  return FC;
}

export class Fx {
  constructor(core) {
    this.core = core;
    const s = core.scene;
    this.M4 = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(0, 0, 0, 'YXZ'); this.P = new THREE.Vector3(); this.S = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
    this.cols = new Map();
    const inst = (geo, mat, n, shadow) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.castShadow = !!shadow; m.count = 0; m.visible = false;
      s.add(m); return m;
    };
    const withCol = m => { m.setColorAt(0, new THREE.Color()); m.instanceColor.setUsage(THREE.DynamicDrawUsage); return m; };
    const basic = (c, o) => new THREE.MeshBasicMaterial(Object.assign({ color: c }, o || {}));
    const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.8 }, o || {}));
    this.m = {
      bullet: withCol(inst(new THREE.CapsuleGeometry(1.6, 12, 2, 6).rotateX(Math.PI / 2), basic(0xffffff, { toneMapped: false }), 360)),
      acid: inst(new THREE.SphereGeometry(5.5, 10, 8), std(0x76ff03, { emissive: 0x3f9a00, emissiveIntensity: 1.1, roughness: 0.3 }), 160, true),
      gem: [0x40c4ff, 0x69f0ae, 0xe040fb].map(c => inst(new THREE.OctahedronGeometry(6), std(c, { emissive: c, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.1, flatShading: true }), 320, true)),
      coin: inst(new THREE.CylinderGeometry(7, 7, 1.8, 20).rotateX(Math.PI / 2), std(0xffc61a, { metalness: 0.85, roughness: 0.25, emissive: 0x5a3a00 }), 170, true),
      puff: inst(new THREE.PlaneGeometry(1, 1), billboard(basic(0xcfcac0, { map: this.smokeTex = softTex('smoke'), transparent: true, opacity: 0.55, depthWrite: false })), 320),
      smoke: inst(new THREE.PlaneGeometry(1, 1), billboard(basic(0x4a4b50, { map: this.smokeTex, transparent: true, opacity: 0.7, depthWrite: false })), 200),
      spark: withCol(inst(new THREE.SphereGeometry(1, 6, 4), basic(0xffffff, { toneMapped: false }), 600)),
      chunk: withCol(inst(new THREE.IcosahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), 260, true)),
      shell: inst(new THREE.CylinderGeometry(0.9, 0.9, 3.6, 6).rotateZ(Math.PI / 2), std(0xd4a017, { metalness: 0.85, roughness: 0.3 }), 90),
      leaf: withCol(inst(new THREE.PlaneGeometry(6, 3), std(0xffffff, { side: THREE.DoubleSide }), 240)),
      flame: withCol(inst(new THREE.PlaneGeometry(1, 1), billboard(basic(0xffffff, { map: this.fireTex = softTex('fire'), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), 480)),
      rocket: inst(new THREE.CylinderGeometry(2.6, 2.6, 14, 10).rotateX(Math.PI / 2), std(0xeeeeee, { roughness: 0.4, metalness: 0.3 }), 70, true),
      rtip: inst(new THREE.ConeGeometry(2.7, 6, 10).rotateX(Math.PI / 2).translate(0, 0, 10), std(0xe53935, { roughness: 0.4 }), 70),
      saw: inst(sawGeo(), std(0xcfd8dc, { metalness: 0.9, roughness: 0.22 }), 48, true),
      goo: inst(new THREE.PlaneGeometry(64, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: splatTex('#5f8f2e', 17), transparent: true, depthWrite: false, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2 }), 170),
      acidS: inst(new THREE.PlaneGeometry(64, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: splatTex('#8cef2a', 77), transparent: true, depthWrite: false, roughness: 0.25, emissive: 0x2a5a00, polygonOffset: true, polygonOffsetFactor: -2 }), 80),
      scorch: inst(new THREE.PlaneGeometry(64, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: radialTex(128, [[0, 'rgba(30,20,12,0.55)'], [0.5, 'rgba(40,28,16,0.3)'], [1, 'rgba(40,28,16,0)']]), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 60),
    };
    for (const k of ['goo', 'acidS']) this.m[k].receiveShadow = true;
    // Anneaux d'onde, explosions, tornades
    this.rings = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), basic(0xffffff, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false; s.add(m); this.rings.push(m);
    }
    this.boomMeshes = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, color: 0xff7a1a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const inn = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, color: 0xffe08a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      o.scale.set(2.2, 2.2, 1); inn.scale.set(1.3, 1.3, 1); inn.position.y = 0.2;
      g.add(o, inn); g.visible = false; s.add(g); this.boomMeshes.push({ g, o, inn });
    }
    const st = document.createElement('canvas'); st.width = st.height = 128;
    const sg = st.getContext('2d'); sg.fillStyle = 'rgba(235,240,245,0.9)';
    for (let i = -128; i < 256; i += 32) { sg.beginPath(); sg.moveTo(i, 0); sg.lineTo(i + 14, 0); sg.lineTo(i + 54, 128); sg.lineTo(i + 40, 128); sg.closePath(); sg.fill(); }
    this.stripe = new THREE.CanvasTexture(st); this.stripe.wrapS = this.stripe.wrapT = THREE.RepeatWrapping; this.stripe.repeat.set(3, 1);
    this.tornados = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.26, 1, 28, 1, true).translate(0, 0.5, 0), basic(0xffffff, { map: this.stripe, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      m.visible = false; s.add(m); this.tornados.push(m);
    }
    this.drops = { heal: [], magnet: [], chest: [] };
    for (const k in this.drops) for (let i = 0; i < 6; i++) this.drops[k].push(makeDrop(k, s));
    // Listes d'effets
    this.parts = []; this.puffs = []; this.chunks = []; this.shells = []; this.decals = []; this.texts = []; this.pops = [];
    this.ringFx = []; this.booms = []; this.bolts = []; this.corpses = []; this.swirl = []; this.cbullets = []; this.cflames = [];
    this.shake = 0; this.flash = 0; this.hurt = 0; this.slow = 0; this.zoom = 0;
    this.localId = 0; this.dmgNums = true; this.shakeOn = true;
  }
  colorOf(s) { let c = this.cols.get(s); if (!c) { c = new THREE.Color(s); this.cols.set(s, c); } return c; }
  clear() {
    for (const k of ['parts', 'puffs', 'chunks', 'shells', 'decals', 'texts', 'pops', 'ringFx', 'booms', 'bolts', 'corpses', 'swirl', 'cbullets', 'cflames']) this[k].length = 0;
    this.shake = this.flash = this.hurt = this.slow = this.zoom = 0;
  }
  hideAll() {
    for (const k in this.m) { const v = this.m[k]; for (const m of Array.isArray(v) ? v : [v]) { m.count = 0; m.visible = false; } }
    for (const r of this.rings) r.visible = false;
    for (const b of this.boomMeshes) b.g.visible = false;
    for (const t of this.tornados) t.visible = false;
    for (const k in this.drops) for (const d of this.drops[k]) d.visible = false;
    for (const l of this.core.booms) l.intensity = 0;
  }

  /* ---------- Générateurs ---------- */
  burst(x, y, col, n, spd, h) {
    const sp = spd || 220;
    for (let i = 0; i < n && this.parts.length < 560; i++) {
      const a = rng.next() * TAU, v = rand(sp * 0.25, sp), life = rand(0.2, 0.5);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, h: h || 22, vh: rand(-40, 220), life, max: life, col, s: rand(1.8, 3.6) });
    }
  }
  puff(x, y, n, size, spd, smoke) {
    for (let i = 0; i < n && this.puffs.length < 300; i++) {
      const a = rng.next() * TAU, v = rand(spd * 0.3, spd), life = rand(0.35, 0.75);
      this.puffs.push({ x: x + Math.cos(a) * size * 0.3, y: y + Math.sin(a) * size * 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, h: size * 0.45, vh: rand(15, 45), life, max: life, s: size * rand(0.6, 1.1), smoke: !!smoke });
    }
  }
  chunk(x, y, col, n, spd, sz) {
    for (let i = 0; i < n && this.chunks.length < 240; i++) {
      const a = rng.next() * TAU, v = rand(spd * 0.35, spd), life = rand(0.6, 1.1);
      this.chunks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, h: Math.max(10, sz * 6), vh: rand(140, 320), rot: rand(0, TAU), vr: rand(-12, 12), life, max: life, col, r: sz * rand(0.6, 1.1) });
    }
  }
  decal(kind, x, y, sc, life) {
    if (this.decals.length > 150) this.decals.shift();
    this.decals.push({ kind, x, y, rot: rng.next() * TAU, sc, life, max: life });
  }
  text(x, y, txt, col, crit, h, size) {
    if (this.texts.length > 60) this.texts.shift();
    this.texts.push({ x: x + rand(-6, 6), y, h: h || 40, txt, life: crit ? 0.8 : 0.6, max: crit ? 0.8 : 0.6, col: col || (crit ? '#ffcb3d' : '#ffffff'), crit: !!crit, size: size || 0 });
  }
  pop(x, y, txt, col, size) { this.pops.push({ txt, x, y, h: 85, life: 1.4, max: 1.4, col, size }); }
  ring(x, y, r, col, w) { this.ringFx.push({ x, y, r, life: 0.45, max: 0.45, col, w: w || 12 }); }
  boom(x, y, r) { if (this.booms.length < 14) this.booms.push({ x, y, r, life: 0.4, max: 0.4 }); }

  /* ---------- Événements de la simulation ---------- */
  onEvent(e, view) {
    const me = this.localId;
    switch (e.e) {
      case 'hit':
        if (this.dmgNums && (e.pid === me || e.crit)) this.text(e.x, e.y, String(Math.max(1, e.v)) + (e.crit ? '!' : ''), e.burn ? '#ff9a3d' : null, e.crit, e.h);
        if (!e.burn) this.burst(e.x, e.y, '#fff3b0', 2, 140, e.h * 0.6);
        break;
      case 'kill': {
        const big = e.boss ? 3 : 1;
        this.puff(e.x, e.y, e.boss ? 18 : Math.round(3 + e.r / 6), e.r * 0.9, 70 + e.r * 3);
        this.chunk(e.x, e.y, '#5f8f2e', (e.boss ? 16 : Math.round(3 + e.r / 7)), 160 + e.r * 4, Math.max(2.5, e.r * 0.22));
        this.burst(e.x, e.y, e.burn ? '#ff8a2a' : '#d6ff7a', e.boss ? 30 : 6 * big, 220);
        this.decal('goo', e.x, e.y, e.r / 14, e.boss ? 20 : 9);
        if (this.corpses.length < 70) this.corpses.push({ type: e.type, x: e.x, y: e.y, r: e.r, ang: e.ang, t: 0.001, id: e.id != null ? e.id : (e.x * 7 + e.y) | 0, elite: e.elite, boss: e.boss, walk: 0, flash: 0, burn: e.burn ? 1 : 0 });
        if (e.boss) { this.boom(e.x, e.y, 200); this.addShake(16); this.flash = 0.35; this.slow = 0.5; this.zoom = 0.06; }
        else if (e.elite) this.slow = Math.max(this.slow, 0.06);
        break;
      }
      case 'fire': {
        const p = view && view.playerById ? view.playerById(e.pid) : null;
        if (p) { p.recoilFx = 1; }
        if (view && view.net) for (const a of e.a) this.cbullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * e.sp, vy: Math.sin(a) * e.sp, life: e.w === 'shotgun' ? rand(0.32, 0.42) : e.life, pellet: e.w === 'shotgun', rage: e.rage });
        if (this.shells.length < 80) {
          const sa = (e.a[0] || 0) + Math.PI / 2 + rand(-0.3, 0.3), sv = rand(90, 150);
          this.shells.push({ x: e.x, y: e.y, vx: Math.cos(sa) * sv, vy: Math.sin(sa) * sv, h: 26, vh: rand(90, 170), rot: rand(0, TAU), vr: rand(-20, 20), life: 1.1, max: 1.1 });
        }
        if (e.w === 'shotgun') { this.puff(e.x, e.y, 2, 10, 60, true); if (e.pid === me) this.addShake(3); }
        break;
      }
      case 'boom': this.boom(e.x, e.y, e.r); this.puff(e.x, e.y, e.big ? 14 : 5, 16, 160, true); this.burst(e.x, e.y, '#ffb347', 10, 260); this.decal('scorch', e.x, e.y, e.r / 70, 5); this.addShake(e.big ? 14 : 5); break;
      case 'ring': this.ring(e.x, e.y, e.r, e.col, 12); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; this.puff(e.x + Math.cos(a) * e.r * 0.8, e.y + Math.sin(a) * e.r * 0.8, 1, 14, 60); } break;
      case 'mega':
        this.boom(e.x, e.y, e.r * 0.45);
        this.ringFx.push({ x: e.x, y: e.y, r: e.r, life: 0.8, max: 0.8, col: e.col, w: 26 });
        for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; this.puff(e.x + Math.cos(a) * 120, e.y + Math.sin(a) * 120, 1, 26, 420, true); }
        if (e.pid === me || e.revive) { this.flash = 0.8; this.slow = 0.45; this.zoom = 0.12; this.addShake(24); }
        break;
      case 'bolt': {
        const pts = [e.x0, e.y0], segs = 7, r = new Rng(e.s);
        for (let i = 1; i < segs; i++) { const f = i / segs; pts.push(e.x0 + (e.x1 - e.x0) * f + r.range(-18, 18), e.y0 + (e.y1 - e.y0) * f + r.range(-18, 18)); }
        pts.push(e.x1, e.y1);
        this.bolts.push({ pts, life: 0.2 });
        this.burst(e.x1, e.y1, '#9be9ff', 8, 220);
        break;
      }
      case 'spark': this.burst(e.x, e.y, '#fff3b0', 3, 200); break;
      case 'acid': this.decal('acid', e.x, e.y, 0.5, 3); break;
      case 'dash': this.puff(e.x, e.y, 6, 14, 90); break;
      case 'hurt': this.burst(e.x, e.y, '#ff5a5f', 12); if (e.pid === me) { this.hurt = 0.3; this.addShake(10); } break;
      case 'down': case 'dead': this.puff(e.x, e.y, 12, 20, 140); break;
      case 'up': this.puff(e.x, e.y, 10, 18, 140); this.ring(e.x, e.y, 120, '#ff8fb8'); break;
      case 'lvl': if (e.pid === me) { this.burst(e.x, e.y, '#ffd23f', 24, 380); this.ring(e.x, e.y, 160, '#ffd23f', 10); } break;
      case 'coin': if (e.pid === me) this.text(e.x + rand(-10, 10), e.y, '+' + e.v, '#ffcb3d', false, 58); break;
      case 'heal': this.text(e.x, e.y, '+' + e.v + ' PV', '#7ed957', false, 58); this.burst(e.x, e.y, '#7ed957', 16, 160); break;
      case 'chest': this.puff(e.x, e.y, 10, 16, 200); this.burst(e.x, e.y, '#ffd23f', 30, 300); break;
      case 'evo': if (e.pid === me) { this.flash = 0.45; } break;
      case 'multi':
        if (e.pid === me && view) {
          const p = view.playerById(e.pid);
          if (p) {
            const n = e.n;
            if (n >= 25) this.pop(p.x, p.y, 'APOCALYPSE ×' + n, '#ff5a5f', 40);
            else if (n >= 12) this.pop(p.x, p.y, 'MASSACRE ×' + n, '#ff8a3d', 34);
            else this.pop(p.x, p.y, 'CARNAGE ×' + n, '#ffd23f', 28);
          }
        }
        break;
      case 'rage': this.ring(e.x, e.y, 140, '#ff7043', 12); break;
      case 'spit': this.puff(e.x, e.y, e.boss ? 4 : 1, 10, 40); break;
    }
  }
  addShake(v) { if (this.shakeOn) this.shake = Math.max(this.shake, v); }

  /* ---------- Simulation des effets ---------- */
  step(dt, view) {
    const damp = Math.max(0, 1 - 3 * dt), air = Math.max(0, 1 - 1.2 * dt);
    const fall = (q, g, b) => { q.vh -= g * dt; q.h += q.vh * dt; if (q.h < 0) { q.h = 0; q.vh = q.vh < -60 ? -q.vh * b : 0; q.vx *= 0.55; q.vy *= 0.55; } };
    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= damp; q.vy *= damp; fall(q, 600, 0.3); q.life -= dt; }
    for (const q of this.puffs) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= damp; q.vy *= damp; q.h += q.vh * dt; q.life -= dt; }
    for (const q of this.chunks) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= air; q.vy *= air; if (q.h > 0.5) q.rot += q.vr * dt; fall(q, 950, 0.35); q.life -= dt; }
    for (const q of this.shells) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= air; q.vy *= air; if (q.h > 0.5) q.rot += q.vr * dt; fall(q, 900, 0.4); q.life -= dt; }
    for (const q of this.swirl) {
      q.a += (3 + 160 / Math.max(20, q.rad)) * dt; q.rad -= (q.rad * 1.4 + 30) * dt; q.rot += dt * 8; q.life -= dt;
      q.x = q.hx + Math.cos(q.a) * q.rad; q.y = q.hy + Math.sin(q.a) * q.rad;
    }
    for (const t of this.texts) { t.h += 45 * dt; t.life -= dt; }
    for (const t of this.pops) { t.h += 30 * dt; t.life -= dt; }
    for (const d of this.decals) d.life -= dt;
    for (const r of this.ringFx) r.life -= dt;
    for (const b of this.booms) b.life -= dt;
    for (const b of this.bolts) b.life -= dt;
    for (const c of this.corpses) c.t += dt * 0.75;
    // Projectiles cosmétiques (mode en ligne)
    for (const b of this.cbullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (view && view.enemies) for (const e of view.enemies) { const dx = e.x - b.x, dy = e.y - b.y, rr = e.r + 4; if (dx * dx + dy * dy < rr * rr) { b.life = 0; break; } }
    }
    for (const f of this.cflames) { const fd = Math.max(0, 1 - 1.7 * dt); f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= fd; f.vy *= fd; f.life -= dt; }
    // Tornades : feuilles aspirées
    if (view) for (const h of view.holes || []) {
      for (let k = 0; k < 3 && this.swirl.length < 220; k++) this.swirl.push({ hx: h.x, hy: h.y, a: rng.next() * TAU, rad: h.r * rand(0.5, 1), life: 1, x: h.x, y: h.y, rot: rand(0, TAU), col: ['#6cc04a', '#a1887f', '#cddc39', '#e0e0e0'][rng.int(4)] });
    }
    const live = q => q.life > 0;
    sweep(this.parts, live); sweep(this.puffs, live); sweep(this.chunks, live); sweep(this.shells, live);
    sweep(this.swirl, q => q.life > 0 && q.rad > 8); sweep(this.texts, live); sweep(this.pops, live); sweep(this.decals, live);
    sweep(this.ringFx, live); sweep(this.booms, live); sweep(this.bolts, live); sweep(this.corpses, c => c.t < 1.6);
    sweep(this.cbullets, live); sweep(this.cflames, live);
    this.shake = Math.max(0, this.shake - 40 * dt);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    this.hurt = Math.max(0, this.hurt - dt);
    this.zoom = Math.max(0, this.zoom - dt * 0.25);
  }
  // Flammes cosmétiques du mode en ligne (le serveur n'envoie que « tel joueur crache du feu dans cette direction »)
  netFlames(view, dt) {
    for (const p of view.players) {
      if (!p.flameOn || p.down) continue;
      p.fAcc = (p.fAcc || 0) + dt;
      while (p.fAcc > 0.035) {
        p.fAcc -= 0.035;
        if (this.cflames.length > 260) continue;
        const a = p.aim + rand(-0.32, 0.32), sp = rand(380, 460) * 1.2;
        this.cflames.push({ x: p.x + Math.cos(p.aim) * 26, y: p.y + Math.sin(p.aim) * 26, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.42, max: 0.42, seed: rng.next() });
      }
    }
  }

  /* ---------- Rendu 3D ---------- */
  render(view, ts) {
    const m = this.m, M4 = this.M4, Q = this.Q, P = this.P, S = this.S, Y = this.Y, E = this.E;
    const setY = (mesh, i, x, y, z, ry, s) => { Q.setFromAxisAngle(Y, ry); P.set(x, y, z); S.set(s, s, s); M4.compose(P, Q, S); mesh.setMatrixAt(i, M4); };
    const setE = (mesh, i, x, y, z, rx, ry, rz, sx, sy, sz) => { E.set(rx, ry, rz); Q.setFromEuler(E); P.set(x, y, z); S.set(sx, sy, sz); M4.compose(P, Q, S); mesh.setMatrixAt(i, M4); };
    const fin = (mesh, n, col) => { mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; if (col && mesh.instanceColor) mesh.instanceColor.needsUpdate = true; };
    const CB = this.colorOf('#ffe27a'), CR = this.colorOf('#ff6a3d');
    let n = 0;
    const bullets = view.net ? this.cbullets : view.bullets;
    for (const b of bullets) { if (n >= 360) break; setY(m.bullet, n, b.x, 24, b.y, Math.PI / 2 - Math.atan2(b.vy, b.vx), b.pellet ? 0.6 : 1); m.bullet.setColorAt(n, b.rage ? CR : CB); n++; }
    fin(m.bullet, n, true);
    n = 0;
    for (const b of view.ebullets) { if (b.dead || n >= 160) continue; setY(m.acid, n++, b.x, 18 + Math.sin(ts * 12 + b.x) * 1.5, b.y, 0, (b.r || 6) / 6); }
    fin(m.acid, n);
    const gc = [0, 0, 0];
    for (const g of view.gems) {
      const k = g.v >= 20 ? 2 : g.v >= 4 ? 1 : 0;
      if (gc[k] >= 320) continue;
      setY(m.gem[k], gc[k]++, g.x, 9 + Math.sin(ts * 4 + g.y * 0.1) * 2.5, g.y, ts * 2 + g.x * 0.1, k === 2 ? 1.45 : k === 1 ? 1.15 : 0.9);
    }
    for (let k = 0; k < 3; k++) fin(m.gem[k], gc[k]);
    n = 0;
    for (const c of view.coins) { if (n >= 170) break; setY(m.coin, n++, c.x, (c.h || 0) + 8, c.y, ts * 6 + c.x * 0.1, c.v > 1 ? 1.3 : 1); }
    fin(m.coin, n);
    let np = 0, ns = 0;
    for (const q of this.puffs) {
      const k = q.life / q.max, s = q.s * 0.38 * (k < 0.35 ? k / 0.35 : 1) * (1.3 - k * 0.5);
      if (q.smoke) { if (ns < 200) setY(m.smoke, ns++, q.x, q.h, q.y, 0, s); }
      else if (np < 320) setY(m.puff, np++, q.x, q.h, q.y, 0, s);
    }
    fin(m.puff, np); fin(m.smoke, ns);
    n = 0;
    for (const q of this.parts) { if (n >= 600) break; setY(m.spark, n, q.x, q.h, q.y, 0, q.s * 0.75 * (0.3 + 0.7 * q.life / q.max)); m.spark.setColorAt(n, this.colorOf(q.col)); n++; }
    fin(m.spark, n, true);
    n = 0;
    for (const q of this.chunks) {
      if (n >= 260) break;
      const k = clamp(q.life / q.max * 2, 0, 1), s = q.r * 1.4 * k;
      setE(m.chunk, n, q.x, q.h + s * 0.5, q.y, q.rot, q.rot * 0.7, 0, s, s * 0.8, s);
      m.chunk.setColorAt(n, this.colorOf(q.col)); n++;
    }
    fin(m.chunk, n, true);
    n = 0;
    for (const q of this.shells) { if (n >= 90) break; setE(m.shell, n++, q.x, q.h + 1, q.y, 0, q.rot, 0, 1, 1, 1); }
    fin(m.shell, n);
    n = 0;
    for (const q of this.swirl) {
      if (n >= 240) break;
      setE(m.leaf, n, q.x, 15 + (1 - clamp(q.life, 0, 1)) * 150, q.y, q.rot, q.rot * 0.6, 0.4, 1, 1, 1);
      m.leaf.setColorAt(n, this.colorOf(q.col)); n++;
    }
    fin(m.leaf, n, true);
    let ng = 0, na = 0, nsc = 0;
    for (const d of this.decals) {
      const s = d.sc * Math.min(1, d.life / 1.5);
      if (d.kind === 'acid') { if (na < 80) setY(m.acidS, na++, d.x, 0.35, d.y, d.rot, s); }
      else if (d.kind === 'scorch') { if (nsc < 60) setY(m.scorch, nsc++, d.x, 0.25, d.y, d.rot, s); }
      else if (ng < 170) setY(m.goo, ng++, d.x, 0.3, d.y, d.rot, s);
    }
    fin(m.goo, ng); fin(m.acidS, na); fin(m.scorch, nsc);
    // Flammes (lance-flammes, zombies qui brûlent, réacteurs des roquettes)
    n = 0;
    const flames = view.net ? this.cflames : view.flames;
    for (const f of flames) {
      if (n >= 360) break;
      const k = 1 - f.life / f.max;
      setY(m.flame, n, f.x, 20 + k * 16 + Math.sin(f.seed * 40 + ts * 20) * 2, f.y, 0, 3.5 + k * 12);
      m.flame.setColorAt(n++, flameCol(k));
    }
    const cx = this.core.camT.x, cz = this.core.camT.z, hx = this.core.viewHX + 60, hz = this.core.viewHZ + 80;
    for (const e of view.enemies) {
      if (!(e.burn > 0) || e.dead || n >= 450) continue;
      if (Math.abs(e.x - cx) > hx || Math.abs(e.y - cz) > hz) continue;
      const fl = rng.next();
      setY(m.flame, n, e.x + rand(-3, 3), e.r * 2.5 + fl * 8, e.y + rand(-3, 3), 0, e.r * (0.45 + fl * 0.35));
      m.flame.setColorAt(n++, flameCol(fl * 0.6));
    }
    for (const r of view.rockets) {
      if (n >= 480) break;
      const sp = Math.hypot(r.vx, r.vy) || 1;
      setY(m.flame, n, r.x - r.vx / sp * 11, 26, r.y - r.vy / sp * 11, 0, 4.5 + rng.next() * 2.5);
      m.flame.setColorAt(n++, flameCol(rng.next() * 0.3));
    }
    fin(m.flame, n, true);
    n = 0;
    for (const r of view.rockets) {
      if (n >= 70) break;
      const ry = Math.PI / 2 - Math.atan2(r.vy, r.vx);
      setY(m.rocket, n, r.x, 26, r.y, ry, 1); setY(m.rtip, n, r.x, 26, r.y, ry, 1); n++;
      if (rng.next() < 0.5) this.puff(r.x, r.y, 1, 7, 15, true);
    }
    fin(m.rocket, n); fin(m.rtip, n);
    n = 0;
    for (const b of view.blades) { if (n >= 48) break; setY(m.saw, n++, b.x, 16, b.y, ts * 18, 1); }
    fin(m.saw, n);
    this.rings.forEach((mesh, i) => {
      const r = this.ringFx[this.ringFx.length - 1 - i];
      if (!r) { mesh.visible = false; return; }
      const k = clamp(r.life / r.max, 0, 1), rad = r.r * (0.25 + 0.75 * (1 - k * k));
      mesh.visible = true; mesh.position.set(r.x, 1.5, r.y); mesh.scale.set(rad, 1, rad);
      mesh.material.color.set(r.col); mesh.material.opacity = k * 0.6;
    });
    this.boomMeshes.forEach((B, i) => {
      const b = this.booms[i];
      if (!b) { B.g.visible = false; return; }
      const k = clamp(b.life / b.max, 0, 1), e = 1 - k, rad = b.r * (0.3 + 0.7 * (1 - (1 - e) * (1 - e)));
      B.g.visible = true; B.g.position.set(b.x, rad * 0.2, b.y); B.g.scale.set(rad, rad * 0.7, rad);
      B.o.material.opacity = Math.min(1, k * 1.4) * 0.6; B.inn.material.opacity = k * 0.75;
    });
    this.core.booms.forEach((l, i) => {
      const b = this.booms[i];
      if (!b) { l.intensity = 0; return; }
      l.position.set(b.x, 80, b.y); l.intensity = 3.5 * clamp(b.life / b.max, 0, 1);
    });
    this.tornados.forEach((mesh, i) => {
      const h = view.holes[i];
      if (!h) { mesh.visible = false; return; }
      const k = Math.min(1, h.t * 4) * clamp((h.life - h.t) * 3, 0, 1), R = Math.max(1, h.r * 0.55 * k);
      mesh.visible = k > 0.01; mesh.position.set(h.x, 0, h.y); mesh.scale.set(R, 190 * k + 1, R);
      mesh.rotation.y = -h.t * 9; mesh.material.opacity = 0.75 * k;
    });
    this.stripe.offset.x = ts * 1.5;
    const used = { heal: 0, magnet: 0, chest: 0 };
    for (const dr of view.drops) {
      const arr = this.drops[dr.type], i = used[dr.type];
      if (!arr || i >= arr.length) continue;
      used[dr.type]++;
      const g = arr[i];
      g.visible = true; g.position.set(dr.x, 4 + Math.sin(ts * 4 + dr.x) * 3, dr.y); g.rotation.y = ts * 1.5 + dr.x;
    }
    for (const k in this.drops) for (let i = used[k]; i < this.drops[k].length; i++) this.drops[k][i].visible = false;
  }
}
function sweep(arr, keep) { let w = 0; for (let i = 0; i < arr.length; i++) if (keep(arr[i])) arr[w++] = arr[i]; arr.length = w; }
function sawGeo() {
  const sh = new THREE.Shape();
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, r = i % 2 ? 13 : 18; if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  const hole = new THREE.Path(); hole.absarc(0, 0, 3, 0, TAU, true); sh.holes.push(hole);
  return new THREE.ExtrudeGeometry(sh, { depth: 2, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.4, bevelSegments: 1 }).rotateX(-Math.PI / 2);
}
function makeDrop(type, scene) {
  const g = new THREE.Group();
  const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6 }, o || {}));
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  if (type === 'heal') {
    add(new THREE.BoxGeometry(18, 12, 14), std(0xf4f4f4, { roughness: 0.4 }), 0, 6, 0);
    const red = std(0xe53935, { emissive: 0x5a0000 });
    add(new THREE.BoxGeometry(10, 1.6, 3.4), red, 0, 12.4, 0);
    add(new THREE.BoxGeometry(3.4, 1.6, 10), red, 0, 12.4, 0);
    add(new THREE.BoxGeometry(8, 3, 2), std(0x9e9e9e), 0, 13, -5);
  } else if (type === 'magnet') {
    const t = add(new THREE.TorusGeometry(8, 3, 10, 20, Math.PI), std(0xe53935, { roughness: 0.4, metalness: 0.3 }), 0, 13, 0);
    t.rotation.z = Math.PI;
    const grey = std(0xcfd8dc, { metalness: 0.7, roughness: 0.3 });
    add(new THREE.BoxGeometry(6.5, 5, 6.5), grey, -8, 15, 0);
    add(new THREE.BoxGeometry(6.5, 5, 6.5), grey, 8, 15, 0);
  } else {
    add(new THREE.BoxGeometry(28, 20, 24), std(0xc68b4e), 0, 10, 0);
    add(new THREE.BoxGeometry(29, 4, 25), std(0xffd23f, { metalness: 0.4, roughness: 0.4, emissive: 0x3a2a00 }), 0, 14, 0);
    add(new THREE.BoxGeometry(30, 3, 26), std(0x8d5a2b), 0, 21, 0);
    add(new THREE.BoxGeometry(5, 6, 2), std(0xffd23f, { metalness: 0.6, roughness: 0.3 }), 0, 14, 12.6);
    const ring = new THREE.Mesh(new THREE.RingGeometry(26, 32, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.position.y = -3;
    g.add(ring);
  }
  g.visible = false;
  scene.add(g);
  return g;
}
export { flameCol };
