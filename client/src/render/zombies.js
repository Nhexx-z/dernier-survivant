// Zombies : modèles Blender riggés, rendus par instanciation avec « skinning » sur le GPU.
// Au chargement, les animations (marche, rampe, attaque, mort) sont échantillonnées une fois : les matrices
// des os sont rangées dans une texture. Chaque zombie ne coûte ensuite qu'une matrice et quelques nombres :
// le shader lit la pose de l'image courante (interpolée) et mélange deux clips (ex. marche → attaque).
import * as THREE from 'three';
import { ZT } from '../../../shared/data.js';
import { model, normClip } from './assets.js';

const FPS = 30;
// Distance parcourue par cycle des clips (m, tools/assets/anims.py : z_walk = Z_STRIDE / 0,55 ; z_crawl : les mains
// tirent de 0,4 m par demi-cycle) et échelle de chaque modèle (tools/assets/zombies.py) : la cadence des jambes
// suit la distance réellement parcourue, les pieds ne glissent pas.
const CYCLE_M = { walk: 0.6 / 0.55, crawl: 0.8 };
const VSCALE = { zm: 1.0, zf: 0.95, zfat: 1.03, zbig: 1.12 };
const VARIANTS = { zm: 420, zf: 420, zfat: 160, zbig: 70 };
const CLIPS = ['walk', 'crawl', 'attack', 'death'];
// type de zombie → variante de modèle, rayon de référence du modèle, clip de déplacement
const TYPE = {
  walker:  { v: ['zm', 'zf'], r0: 12, move: 'walk' },
  crawler: { v: ['zm', 'zf'], r0: 10.5, move: 'crawl' },
  brute:   { v: ['zfat'], r0: 17, move: 'walk' },
  spitter: { v: ['zm', 'zf'], r0: 12, move: 'walk' },
  giant:   { v: ['zbig'], r0: 19, move: 'walk' },
  boss:    { v: ['zbig'], r0: 23, move: 'walk' },
};
// Teintes réalistes (tissus délavés) choisies par zombie
const SHIRTS = ['#6b7a8f', '#8a3b33', '#4f5d45', '#7d6b52', '#3b4a5e', '#9a8f7a', '#5a4a6a', '#3a3a3a', '#a07a3a', '#5e6e74', '#7a5a5a', '#b0a890'].map(c => new THREE.Color(c));
const PANTS = ['#2f3a4a', '#3b3b3b', '#5a4e3a', '#4a5240', '#2a2a2a', '#45505e', '#5a4a3a'].map(c => new THREE.Color(c));
const SKINS = ['#d8e0c8', '#e0dcd0', '#c8d4c0', '#d8d0d8', '#e8e4d4'].map(c => new THREE.Color(c));

let loadP = null;
export function preloadZombies() {
  if (!loadP) loadP = Promise.all(Object.keys(VARIANTS).map(v => model('zombie_' + v).then(g => [v, g])));
  return loadP;
}

// Échantillonne les clips : texture (largeur = os × 4 colonnes de matrice, hauteur = images)
function bakeAnim(g) {
  let sk = null;
  g.scene.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
  g.scene.updateMatrixWorld(true);
  const skel = sk.skeleton, nb = skel.bones.length;
  const byName = {};
  for (const c of g.animations) byName[c.name] = normClip(c);
  const info = {};
  let rows = 0;
  for (const n of CLIPS) {
    const c = byName[n];
    const F = c ? Math.max(1, Math.round(c.duration * FPS)) : 1;
    info[n] = { start: rows, frames: F, loop: n !== 'death' };
    rows += F + 1;
  }
  const data = new Float32Array(rows * nb * 16);
  const mixer = new THREE.AnimationMixer(g.scene);
  const M = new THREE.Matrix4(), pre = sk.matrixWorld.clone().multiply(sk.bindMatrixInverse), bind = sk.bindMatrix;
  for (const n of CLIPS) {
    const c = byName[n], I = info[n];
    mixer.stopAllAction();
    if (c) mixer.clipAction(c).play();
    for (let f = 0; f <= I.frames; f++) {
      const t = I.loop ? (f % I.frames) / FPS : Math.min(f, I.frames) / FPS;
      mixer.setTime(c ? Math.min(t, c.duration - 1e-4) : 0);
      g.scene.updateMatrixWorld(true);
      skel.update();
      for (let i = 0; i < nb; i++) {
        M.fromArray(skel.boneMatrices, i * 16).premultiply(pre).multiply(bind);
        M.toArray(data, ((I.start + f) * nb + i) * 16);
      }
    }
  }
  const tex = new THREE.DataTexture(data, nb * 4, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return { tex, info, geo: sk.geometry, mat: sk.material };
}

const VERT = `
uniform sampler2D uAnim;
attribute vec4 skinIndex; attribute vec4 skinWeight; attribute vec4 color;
attribute vec4 iA; attribute vec4 iC0; attribute vec4 iC1; attribute vec4 iC2;
varying vec3 vTint; varying vec3 vEmis; varying float vFlash;
mat4 zBone(int row, float bi){ int x = int(bi) * 4;
  return mat4(texelFetch(uAnim, ivec2(x, row), 0), texelFetch(uAnim, ivec2(x + 1, row), 0), texelFetch(uAnim, ivec2(x + 2, row), 0), texelFetch(uAnim, ivec2(x + 3, row), 0)); }
mat4 zPose(int row){
  return skinWeight.x * zBone(row, skinIndex.x) + skinWeight.y * zBone(row, skinIndex.y) + skinWeight.z * zBone(row, skinIndex.z) + skinWeight.w * zBone(row, skinIndex.w); }
mat4 zFrame(float rowf){ float r0 = floor(rowf); float f = rowf - r0; mat4 a = zPose(int(r0)); if (f > 0.02) a += (zPose(int(r0) + 1) - a) * f; return a; }
mat4 zSkin(){ mat4 m = zFrame(iA.x); if (iA.z > 0.01) m += (zFrame(iA.y) - m) * iA.z; return m; }
`;
const VERT_SKIN = `
  mat4 zS = zSkin();
  vec3 objectNormal = normalize(mat3(zS) * normal);
`;
const VERT_POS = `
  vec3 transformed = (zS * vec4(position, 1.0)).xyz;
`;

export class Zombies {
  constructor(core) {
    this.core = core;
    this.v = {};
    this.ready = false;
    this.uTime = { value: 0 };
    this.walkD = new Map(); this.frame = 0;
    this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.P = new THREE.Vector3(); this.S = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
    this.C = new THREE.Color();
    // Ombres « pastille » sous chaque zombie (contact au sol)
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), 900);
    this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1;
    core.scene.add(this.blob);
    this.toxic = new THREE.Color('#a6ff4a'); this.curse = new THREE.Color('#b07cff');
    preloadZombies().then(list => { for (const [v, gl] of list) this.build(v, gl); this.ready = true; this.setShadows(this.shadows); });
  }
  build(v, gl) {
    const B = bakeAnim(gl), n = VARIANTS[v];
    const geo = B.geo.clone();
    const A = {
      iA: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      iC0: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      iC1: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      iC2: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    };
    for (const k in A) { A[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, A[k]); }
    if (!geo.attributes.color) geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4));
    const src = B.mat;
    const mat = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, roughness: 1, metalness: src.metalnessMap ? 1 : 0 });
    // faces avant seulement : la peau reste sous les vêtements déchirés, l'envers du tissu ne se voit jamais en jeu
    if (src.normalScale) mat.normalScale.copy(src.normalScale);
    const uAnim = { value: B.tex };
    mat.onBeforeCompile = sh => {
      sh.uniforms.uAnim = uAnim; sh.uniforms.uTime = this.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT + 'uniform float uTime;')
        .replace('#include <beginnormal_vertex>', VERT_SKIN)
        .replace('#include <begin_vertex>', VERT_POS + `
          transformed.y -= iA.w;
          float eyes = color.r * color.g * color.b;
          vec3 tint = vec3(1.0);
          tint = mix(tint, iC0.rgb, color.r * (1.0 - eyes));
          tint = mix(tint, iC1.rgb, color.g * (1.0 - eyes));
          tint = mix(tint, iC2.rgb, color.b * (1.0 - eyes));
          vTint = tint;
          float burn = iC1.a * (0.6 + 0.4 * sin(uTime * 18.0 + iC2.a * 40.0));
          vec3 eyeCol = iC2.a < 0.5 ? vec3(0.9, 0.95, 0.6) * 0.4 : iC2.a < 1.5 ? vec3(0.7, 1.0, 0.2) * 3.0 : iC2.a < 2.5 ? vec3(1.0, 0.15, 0.05) * 4.0 : vec3(0.75, 0.3, 1.0) * 3.5;
          vEmis = eyeCol * eyes + vec3(1.0, 0.35, 0.05) * burn * 0.5;
          vFlash = iC0.a;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying vec3 vEmis; varying float vFlash;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTint;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFlash);')
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vEmis + vec3(vFlash * 0.5);')
        // liseré froid sur les contours : les zombies se détachent de l'herbe
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rimK = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += vec3(0.55, 0.75, 0.6) * (0.35 + diffuseColor.rgb) * smoothstep(0.5, 1.0, rimK) * 0.45;`);
    };
    // Matériau d'ombre portée avec le même squelette
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = sh => {
      sh.uniforms.uAnim = uAnim;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT.replace('attribute vec4 color;', 'attribute vec4 color;') + '\n')
        .replace('#include <begin_vertex>', 'mat4 zS = zSkin();\n' + VERT_POS + 'transformed.y -= iA.w;');
    };
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.customDepthMaterial = depth;
    mesh.receiveShadow = true;
    this.core.scene.add(mesh);
    this.v[v] = { mesh, A, info: B.info, n: 0, cap: n };
  }
  setShadows(on) {
    this.shadows = !!on;
    for (const k in this.v) this.v[k].mesh.castShadow = this.shadows;
  }
  /**
   * @param list    zombies vivants (sim ou réseau)
   * @param corpses cadavres en train de tomber (effets client)
   * @param players joueurs (pour l'animation d'attaque à proximité)
   */
  update(list, corpses, ts, players) {
    this.uTime.value = ts;
    if (++this.frame % 120 === 0) for (const [k, w] of this.walkD) if (w.f < this.frame - 60) this.walkD.delete(k);
    const core = this.core, hx = core.viewHX + 160, hz = core.viewHZ + 200, cx = core.camT.x, cz = core.camT.z;
    for (const k in this.v) this.v[k].n = 0;
    let nb = 0;
    const { M, Q, P, S } = this;
    const put = (e, death) => {
      const T = TYPE[e.type] || TYPE.walker;
      const id = e.id || 0, h = ((id * 2654435761) >>> 0) / 4294967296;
      const vn = T.v[T.v.length > 1 ? (id & 1) : 0], V = this.v[vn];
      if (!V || V.n >= V.cap) return;
      const i = V.n++;
      const s = e.r / T.r0 * (0.94 + h * 0.12);
      Q.setFromAxisAngle(this.Y, Math.PI / 2 - e.ang);
      P.set(e.x, 0, e.y); S.set(s * 28.5, s * 28.5, s * 28.5);
      M.compose(P, Q, S);
      V.mesh.setMatrixAt(i, M);
      if (nb < 900) {
        M.makeScale(e.r * 2.4, 1, e.r * 2.4); M.setPosition(e.x, 0.4, e.y);
        this.blob.setMatrixAt(nb++, M);
      }
      // animation
      const I = V.info, mv = I[T.move], cyc = CYCLE_M[T.move] * (VSCALE[vn] || 1) * s * 28.5;
      let rowA, rowB = 0, mix = 0, sink = 0;
      if (death > 0) {
        const D = I.death, tt = death / 0.75;
        rowA = D.start + Math.min(D.frames, tt * FPS);
        sink = Math.max(0, death - 1.05) * 1.1;
        // début de la chute fondu depuis la dernière pose de marche (pas de saut de pose)
        const w = this.walkD.get(id);
        if (w && death < 0.12) { rowB = mv.start + (((w.d / cyc + h) % 1 + 1) % 1) * mv.frames; mix = 1 - death / 0.12; }
      } else {
        // distance parcourue vers l'avant, mesurée sur les positions affichées (jeu local comme en ligne)
        let w = this.walkD.get(id);
        if (!w) { w = { x: e.x, y: e.y, d: 0, f: 0 }; this.walkD.set(id, w); }
        const dx = e.x - w.x, dy = e.y - w.y;
        if (dx * dx + dy * dy < 1600) w.d += dx * Math.cos(e.ang) + dy * Math.sin(e.ang);
        w.x = e.x; w.y = e.y; w.f = this.frame;
        const ph = ((w.d / cyc + h) % 1 + 1) % 1;
        rowA = mv.start + ph * mv.frames;
        // attaque quand un joueur est tout près
        if (players) {
          let d2 = 1e9;
          for (const p of players) { if (!p || p.out || p.down) continue; const dx = p.x - e.x, dy = p.y - e.y; d2 = Math.min(d2, dx * dx + dy * dy); }
          const d = Math.sqrt(d2), k = Math.max(0, Math.min(1, (e.r + 46 - d) / 22));
          if (k > 0) { const at = I.attack; rowB = at.start + ((ts * 1.1 + h) % 1) * at.frames; mix = k; }
        }
      }
      V.A.iA.setXYZW(i, rowA, rowB, mix, sink);
      // teintes
      const sh = SHIRTS[Math.floor(h * SHIRTS.length)], pa = PANTS[Math.floor(((h * 7.3) % 1) * PANTS.length)];
      const flash = e.flash > 0 ? 0.55 : 0, burn = e.burn > 0 ? 1 : 0;
      if (e.type === 'spitter') V.A.iC0.setXYZW(i, 0.45, 0.5, 0.25, flash);
      else V.A.iC0.setXYZW(i, sh.r * 1.5, sh.g * 1.5, sh.b * 1.5, flash);
      V.A.iC1.setXYZW(i, pa.r * 1.6, pa.g * 1.6, pa.b * 1.6, burn);
      let sk = SKINS[Math.floor(((h * 13.7) % 1) * SKINS.length)];
      if (e.cursed) sk = this.curse; else if (e.elite) sk = this.toxic; else if (e.type === 'spitter') sk = this.C.setRGB(0.9, 1.0, 0.6);
      const eye = e.boss ? 2 : e.cursed ? 3 : e.elite ? 1 : 0;
      V.A.iC2.setXYZW(i, sk.r, sk.g, sk.b, eye);
    };
    if (this.ready) {
      for (const e of list) {
        if (e.dead) continue;
        if (Math.abs(e.x - cx) > hx || Math.abs(e.y - cz) > hz) continue;
        put(e, 0);
      }
      if (corpses) for (const c of corpses) { if (Math.abs(c.x - cx) > hx || Math.abs(c.y - cz) > hz) continue; put(c, c.t); }
    }
    for (const k in this.v) {
      const V = this.v[k];
      V.mesh.count = V.n; V.mesh.visible = V.n > 0;
      V.mesh.instanceMatrix.needsUpdate = true;
      for (const a in V.A) { const at = V.A[a]; at.clearUpdateRanges(); at.addUpdateRange(0, V.n * 4); at.needsUpdate = true; }
    }
    this.blob.count = nb; this.blob.visible = nb > 0; this.blob.instanceMatrix.needsUpdate = true;
  }
}
