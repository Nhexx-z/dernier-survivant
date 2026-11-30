// Zombies : un seul maillage instancié pour TOUS les zombies (1 appel GPU).
// Chaque sommet sait à quelle partie du corps il appartient ; le shader anime la démarche, les bras tendus,
// la mâchoire, la tête qui ballotte et la chute à la mort. Le processeur ne calcule qu'une matrice par zombie.
import * as THREE from 'three';
import { ZT } from '../../../shared/data.js';

const MAXZ = 520;
// Parties animées
const TORSO = 0, HEAD = 1, JAW = 2, ARML = 3, ARMR = 4, LEGL = 5, LEGR = 6;
// Emplacements de couleur
const SKIN = 0, SHIRT = 1, PANTS = 2, EYE = 3, HAIR = 4, DARK = 5, BONE = 6, WOUND = 7;

function buildGeometry() {
  const parts = [];
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const add = (geo, part, slot, pivot, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    E.set(rx, ry, rz); Q.setFromEuler(E); P.set(x, y, z); S.set(sx, sy, sz);
    geo.applyMatrix4(M4.compose(P, Q, S));
    const g = geo.index ? geo.toNonIndexed() : geo;
    const n = g.attributes.position.count;
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    g.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
    const pv = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pv[i * 3] = pivot[0]; pv[i * 3 + 1] = pivot[1]; pv[i * 3 + 2] = pivot[2]; }
    g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  const cap = (r, l, cs = 4, rs = 10) => new THREE.CapsuleGeometry(r, l, cs, rs);
  const sph = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
  const NONE = [0, 0, 0];
  // Torse (chemise déchirée), ventre qui dépasse, épaules
  add(cap(6, 7, 4, 12), TORSO, SHIRT, NONE, 0, 21.5, 0, 0, 0, 0, 1.15, 1, 0.85);
  add(sph(4.6, 10, 8), TORSO, SKIN, NONE, 0.8, 15.6, 3.6, 0, 0, 0, 1.1, 0.8, 0.7);
  add(sph(1.6, 8, 6), TORSO, WOUND, NONE, -3.6, 22, 4.6);
  add(sph(1.1, 8, 6), TORSO, WOUND, NONE, 2.4, 25.5, 4.9);
  add(new THREE.CylinderGeometry(6.5, 7.2, 2.2, 12), TORSO, DARK, NONE, 0, 15, 0, 0, 0, 0, 1.12, 1, 0.82); // ceinture
  add(cap(2.4, 3, 3, 8), TORSO, SKIN, NONE, 0, 29, 1.6, 0.4); // cou
  // Tête : crâne, oreilles, arcades, nez, yeux, cheveux clairsemés, cicatrice
  const head = [0, 29.5, 2.6];
  add(sph(6.4, 16, 12), HEAD, SKIN, head, 0, 35.2, 4, 0, 0, 0, 1, 1.05, 1);
  add(sph(1.6, 8, 6), HEAD, SKIN, head, -6.2, 35.2, 3.6, 0, 0, 0, 0.6, 1, 0.9);
  add(sph(1.6, 8, 6), HEAD, SKIN, head, 6.2, 35.2, 3.6, 0, 0, 0, 0.6, 1, 0.9);
  add(cap(1.1, 6.5, 2, 6), HEAD, SKIN, head, 0, 37.6, 9.4, 0, 0, Math.PI / 2, 1, 1, 0.9);
  add(sph(1.3, 8, 6), HEAD, SKIN, head, 0, 35.4, 10.4, 0, 0, 0, 0.9, 1.1, 1);
  add(sph(1.75, 10, 8), HEAD, EYE, head, -2.5, 36.2, 9.2);
  add(sph(1.3, 10, 8), HEAD, EYE, head, 2.5, 36.6, 9.4);
  add(sph(0.7, 6, 4), HEAD, DARK, head, -2.5, 36.2, 10.7);
  add(sph(0.55, 6, 4), HEAD, DARK, head, 2.5, 36.6, 10.6);
  for (const [x, z, s] of [[-2.5, 0, 1.6], [1.8, -1.6, 1.4], [3.4, 2, 1.1], [-3.8, 3.2, 1.2], [0.4, 3.8, 1.3]]) add(sph(s, 8, 6), HEAD, HAIR, head, x, 41, 3 + z);
  add(new THREE.BoxGeometry(0.6, 4.5, 0.6), HEAD, WOUND, head, 3.8, 38.5, 8.4, 0, 0, 0.6);
  // Mâchoire qui s'ouvre (avec dents)
  const jaw = [0, 32.2, 6.5];
  add(new THREE.SphereGeometry(4.2, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), JAW, SKIN, jaw, 0, 32.4, 6.2, 0, 0, 0, 1.15, 0.9, 1.1);
  add(new THREE.BoxGeometry(5.4, 1.2, 1), JAW, BONE, jaw, 0, 32.6, 10.3);
  add(new THREE.BoxGeometry(6, 1.6, 3), HEAD, DARK, head, 0, 33.2, 9.3);
  // Bras tendus vers l'avant : manche, avant-bras, main crochue
  for (const [part, sx] of [[ARML, -1], [ARMR, 1]]) {
    const piv = [9 * sx, 26, 1.5];
    add(cap(2.5, 5, 3, 8), part, SHIRT, piv, 9 * sx, 26, 4.5, Math.PI / 2, 0, 0);
    add(cap(2, 7, 3, 8), part, SKIN, piv, 9.4 * sx, 25.2, 12.5, Math.PI / 2 - 0.12, 0, 0);
    add(sph(2.5, 8, 6), part, SKIN, piv, 9.6 * sx, 24.4, 18.4, 0, 0, 0, 1, 0.8, 1.2);
    for (let f = -1; f <= 1; f++) add(cap(0.6, 2.2, 2, 4), part, SKIN, piv, 9.6 * sx + f * 1.3, 23.3, 20.4, Math.PI / 2 + 0.5, 0, 0);
  }
  // Jambes : cuisse, tibia (pantalon déchiré), chaussure
  for (const [part, sx] of [[LEGL, -1], [LEGR, 1]]) {
    const piv = [3.6 * sx, 15, 0];
    add(cap(2.9, 4.5, 3, 8), part, PANTS, piv, 3.6 * sx, 11.2, 0.4, 0.08, 0, 0);
    add(cap(2.5, 4, 3, 8), part, PANTS, piv, 3.6 * sx, 5.6, 0.2, -0.05, 0, 0);
    add(sph(1.8, 8, 6), part, SKIN, piv, 3.6 * sx, 3.2, 1.2);
    add(new THREE.BoxGeometry(4.6, 2.8, 7.6), part, DARK, piv, 3.6 * sx, 1.4, 1.4);
  }
  const merged = mergeNonIndexed(parts);
  merged.computeBoundingSphere();
  return merged;
}
function mergeNonIndexed(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['aPart', 1], ['aSlot', 1], ['aPivot', 3]]) {
    const arr = new Float32Array(n * size);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

const VERT_HEAD = `
attribute float aPart; attribute float aSlot; attribute vec3 aPivot;
attribute vec3 iSkin; attribute vec3 iShirt; attribute vec3 iPants; attribute vec4 iAnim; attribute vec4 iMisc;
uniform float uTime;
varying vec3 vTint; varying vec3 vEmis;
mat3 rX(float a){ float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
mat3 rZ(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0.0, -s,c,0.0, 0.0,0.0,1.0); }
vec3 animP(vec3 p, float isN) {
  float ph = iAnim.x, death = iAnim.w, fat = iMisc.x, lean = iMisc.y, sd = iMisc.w;
  float sw = sin(ph);
  vec3 piv = aPivot * (1.0 - isN);
  // Silhouette : les gros zombies sont plus larges
  if (aPart < 0.5 || aPart > 4.5) { p.x *= fat; p.z *= mix(1.0, fat, 0.6); piv.x *= fat; }
  if (aPart > 2.5 && aPart < 4.5) { float sx = sign(aPivot.x); if (isN < 0.5) { p.x += (fat - 1.0) * 8.0 * sx; } piv.x += (fat - 1.0) * 8.0 * sx; }
  mat3 R = mat3(1.0);
  if (aPart > 4.5 && aPart < 5.5) R = rX(sw * 0.6);
  else if (aPart > 5.5) R = rX(-sw * 0.6);
  else if (aPart > 2.5 && aPart < 3.5) R = rX(-0.1 + sw * 0.22 + sin(uTime * 2.3 + sd * 9.0) * 0.06) * rZ(0.1);
  else if (aPart > 3.5 && aPart < 4.5) R = rX(-0.1 - sw * 0.22 + sin(uTime * 2.1 + sd * 7.0) * 0.06) * rZ(-0.1);
  else if (aPart > 1.5 && aPart < 2.5) R = rX(0.15 + 0.22 * (0.5 + 0.5 * sin(uTime * 6.0 + sd * 40.0)));
  p = R * (p - piv) + piv;
  // La tête (et la mâchoire) ballotte
  if (aPart > 0.5 && aPart < 2.5) {
    vec3 hp = vec3(0.0, 29.5, 2.6) * (1.0 - isN);
    p = rZ(sin(ph * 0.5 + sd * 6.0) * 0.2) * rX(0.12 + lean * 0.4 + sin(ph) * 0.05) * (p - hp) + hp;
  }
  // Le haut du corps penche en avant (beaucoup pour les rampants)
  if (aPart < 4.5) { vec3 hip = vec3(0.0, 15.0, 0.0) * (1.0 - isN); p = rX(0.2 + lean) * (p - hip) + hip; }
  if (isN < 0.5) p.y += abs(sw) * 1.1;
  // Mort : chute en arrière puis enfoncement dans le sol
  if (death > 0.0) {
    float f = min(1.0, death * 2.4); f = f * f * (3.0 - 2.0 * f);
    p = rX(-1.45 * f) * p;
    if (isN < 0.5) p.y -= max(0.0, death - 0.95) * 26.0;
  }
  return p;
}`;

export class Zombies {
  constructor(core) {
    this.core = core;
    const geo = buildGeometry();
    const n = MAXZ;
    this.attr = {
      iSkin: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      iShirt: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      iPants: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      iAnim: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      iMisc: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    };
    for (const k in this.attr) { this.attr[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, this.attr[k]); }
    this.uTime = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = animP(normal, 1.0);')
        .replace('#include <begin_vertex>', `vec3 transformed = animP(position, 0.0);
          float sl = aSlot;
          vec3 hair = mix(vec3(0.18,0.13,0.09), vec3(0.32,0.3,0.22), fract(iMisc.w * 7.0));
          vTint = sl < 0.5 ? iSkin : sl < 1.5 ? iShirt : sl < 2.5 ? iPants : sl < 3.5 ? vec3(0.95,0.95,0.85) : sl < 4.5 ? hair : sl < 5.5 ? vec3(0.13,0.12,0.12) : sl < 6.5 ? vec3(0.92,0.9,0.76) : vec3(0.55,0.1,0.08);
          vec3 eye = iMisc.z < 0.5 ? vec3(0.9,0.95,0.6) : iMisc.z < 1.5 ? vec3(1.0,0.9,0.1) : iMisc.z < 2.5 ? vec3(1.0,0.12,0.08) : vec3(0.75,0.3,1.0);
          vEmis = (sl > 2.5 && sl < 3.5) ? eye * 1.6 : vec3(0.0);
          float fl = iAnim.y, bu = iAnim.z * (0.6 + 0.4 * sin(uTime * 18.0 + iMisc.w * 50.0));
          vTint = mix(vTint, vec3(1.0, 0.45, 0.12), bu * 0.55);
          vTint = mix(vTint, vec3(1.0), fl);
          vEmis += vec3(1.0, 0.35, 0.05) * bu * 0.35 + vec3(fl * 0.6);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying vec3 vEmis;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vTint, opacity );')
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vEmis;');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    core.scene.add(this.mesh);
    // Ombres « pastille » sous chaque zombie (beaucoup moins coûteuses que de vraies ombres portées)
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), n);
    this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1;
    core.scene.add(this.blob);
    // Couleurs de base par type
    this.cols = {};
    for (const k in ZT) this.cols[k] = { skin: new THREE.Color(ZT[k].skin), shirt: new THREE.Color(ZT[k].shirt), pants: new THREE.Color(ZT[k].pants) };
    this.toxic = new THREE.Color('#b6ff3a'); this.curse = new THREE.Color('#b07cff');
    this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.P = new THREE.Vector3(); this.S = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
    this.C = new THREE.Color();
  }
  /**
   * @param list   zombies vivants (sim ou réseau)
   * @param corpses cadavres en train de tomber (effets client)
   */
  update(list, corpses, ts) {
    this.uTime.value = ts;
    const core = this.core, hx = core.viewHX + 160, hz = core.viewHZ + 200, cx = core.camT.x, cz = core.camT.z;
    const A = this.attr, M = this.M, Q = this.Q, P = this.P, S = this.S;
    let n = 0;
    const put = (e, death) => {
      const T = ZT[e.type] || ZT.walker, s = e.r / 12, c = this.cols[e.type] || this.cols.walker;
      Q.setFromAxisAngle(this.Y, Math.PI / 2 - e.ang);
      P.set(e.x, 0, e.y); S.set(s, s, s);
      M.compose(P, Q, S);
      this.mesh.setMatrixAt(n, M);
      M.makeScale(e.r * 2.6, 1, e.r * 2.6); M.setPosition(e.x, 0.4, e.y);
      this.blob.setMatrixAt(n, M);
      const id = e.id || 0, v = ((id * 2654435761) >>> 0) / 4294967296;
      const skin = e.cursed ? this.curse : e.elite ? this.toxic : c.skin;
      this.C.copy(skin).multiplyScalar(0.88 + v * 0.24);
      A.iSkin.setXYZ(n, this.C.r, this.C.g, this.C.b);
      this.C.copy(c.shirt).multiplyScalar(0.8 + ((v * 7) % 1) * 0.35);
      A.iShirt.setXYZ(n, this.C.r, this.C.g, this.C.b);
      A.iPants.setXYZ(n, c.pants.r, c.pants.g, c.pants.b);
      A.iAnim.setXYZW(n, e.walk || 0, e.flash > 0 ? 0.85 : 0, e.burn > 0 ? 1 : 0, death);
      A.iMisc.setXYZW(n, T.fat ? 1.35 : 1, e.type === 'crawler' ? 0.55 : e.type === 'giant' ? 0.12 : 0, e.boss ? 2 : e.cursed ? 3 : e.elite ? 1 : 0, v);
      n++;
    };
    for (const e of list) {
      if (e.dead || n >= MAXZ) continue;
      if (Math.abs(e.x - cx) > hx || Math.abs(e.y - cz) > hz) continue;
      put(e, 0);
    }
    if (corpses) for (const c of corpses) { if (n >= MAXZ) break; if (Math.abs(c.x - cx) > hx || Math.abs(c.y - cz) > hz) continue; put(c, c.t); }
    this.mesh.count = n; this.blob.count = n;
    this.mesh.visible = this.blob.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true; this.blob.instanceMatrix.needsUpdate = true;
    for (const k in A) { A[k].needsUpdate = true; A[k].updateRange.count = n * A[k].itemSize; A[k].updateRange.offset = 0; }
  }
}
