// Décors 3D (modèles Blender) : un maillage instancié par pièce de chaque variante, reconstruit quand la caméra
// change de zone. Tous les matériaux sont « peints » (palette du lieu, style.js) : rochers à facettes avec mousse
// et fissures, écorces striées, feuillage en dégradé qui ondule au vent, objets fabriqués aux couleurs posées au
// pinceau. Chaque objet prend une variante (rocher, arbre…) et une teinte légèrement différente : rien ne se répète.
// Des détails non solides (cailloux, petites plantes, champignons, brindilles) habillent le sol entre les décors.
// Le feuillage s'efface (tramage) quand il cache un survivant.
import * as THREE from 'three';
import { PropField, LIGHTS, SOLID, CITY_TILE } from '../../../shared/obstacles.js';
import { hash } from '../../../shared/rng.js';
import { model, tex } from './assets.js';
import { SCALE } from './survivor.js';
import { CAM_EL } from './core.js';
import { style } from './style.js';

const CAP = 400;
const CAR_COLORS = { car: 0xb0302a, carB: 0x2f5f9a, carC: 0xd8a83a };
// Détails de sol par lieu : [type, poids] ; dens = part des cellules de 64 unités qui en reçoivent un
const DETAILS = {
  prairie:   { dens: 0.42, kinds: [['d_pebbles', 2], ['d_stone', 1.4], ['d_plant', 2], ['d_plant~1', 1.4], ['d_twig', 0.5], ['bush', 0.55], ['d_mush', 0.3]] },
  foret:     { dens: 0.55, kinds: [['d_fern', 3], ['d_mush', 1.4], ['d_twig', 1.5], ['d_stone', 1.2], ['d_plant~1', 1.4], ['d_pebbles', 0.8], ['fern', 0.8], ['bush', 0.4]] },
  cimetiere: { dens: 0.4,  kinds: [['d_stone', 2], ['d_pebbles', 2], ['d_twig', 1.5], ['d_mush', 0.6], ['d_plant~1', 0.8]] },
  desert:    { dens: 0.48, kinds: [['d_succ', 2], ['d_pebbles', 2.5], ['d_stone', 2], ['drybush', 0.7], ['d_twig', 0.5]] },
  ville:     { dens: 0.5,  kinds: [['d_pebbles', 1], ['d_plant', 1.5], ['d_plant~1', 1], ['d_stone', 0.6], ['bush', 0.9]] },
};
const ROCKY = { rock: 1, sandrock: 1, d_stone: 1, d_pebbles: 1 };
const LEAFY = { tree: 1, bush: 0.7, fern: 0.5, d_fern: 0.5, d_plant: 0.4 };
// Échelle visuelle (les rochers dépassent un peu leur rayon de collision pour ne pas disparaître dans l'herbe)
const VIS = { rock: 1.2, sandrock: 1.3 };

let loadP = null;
export function preloadProps() { if (!loadP) loadP = model('props'); return loadP; }

function pickW(list, r) {
  let tot = 0;
  for (const it of list) tot += it[1];
  let x = r * tot;
  for (const it of list) { if (x < it[1]) return it[0]; x -= it[1]; }
  return list[list.length - 1][0];
}

/* ---------- GLSL commun aux matériaux peints ---------- */
// vC : couleur de sommet Blender (voir tools/assets/nature.py) ; vObj : position dans l'objet (mètres) ;
// vWN / vWP : normale et position monde ; vI : données d'instance (teinte, mousse ou automne, hasard)
const VARYINGS = 'varying vec4 vC; varying vec3 vObj; varying vec3 vWN; varying vec3 vWP; varying vec3 vI;';
const COMMON_F = `
  ${VARYINGS}
  uniform sampler2D tNoise;
  float tri(vec3 p, vec3 n, int ch){
    vec3 w = abs(n); w /= (w.x + w.y + w.z + 1e-4);
    vec4 r = texture2D(tNoise, p.yz) * w.x + texture2D(tNoise, p.xz + 0.37) * w.y + texture2D(tNoise, p.xy + 0.71) * w.z;
    return ch == 0 ? r.r : ch == 1 ? r.g : ch == 2 ? r.b : r.a;
  }`;
const SEE_F = `
  uniform vec4 uSee[4]; uniform float uCot;
  void seeThrough(){
    float k = 0.0;
    for (int i = 0; i < 4; i++) {
      if (uSee[i].w < 0.5) continue;
      vec2 g = vec2(vWP.x, vWP.z - uCot * (vWP.y - 26.0));
      k = max(k, (1.0 - smoothstep(46.0, 96.0, length(g - uSee[i].xy))) * smoothstep(30.0, 66.0, vWP.y));
    }
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (k * 0.85 > dither) discard;
  }`;

export class Props {
  constructor(core, nature) {
    this.core = core;
    this.nature = nature;
    this.placed = [];
    this.parts = {};       // variante → [{ mesh, m }]
    this.variants = {};    // type → noms de ses variantes
    this.cnt = {};
    this.key = '';
    this.lights = [];
    this.field = null;
    this.ready = false;
    this.mats = {};
    this.mapId = '';
    this.autumn = 0;
    const U = this.u = Object.assign({}, nature.u, {
      uSee: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uCot: { value: Math.cos(CAM_EL) / Math.sin(CAM_EL) },
      uStrata: { value: 0 }, uMossAmt: { value: 1 }, uDay: { value: 1 },
    });
    for (const k of ['R0', 'R1', 'R2', 'M0', 'M1', 'L0', 'L1', 'L2', 'L3', 'B0', 'B1', 'G1']) U['u' + k] = { value: new THREE.Color() };
    // palette d'automne (feuillage roux)
    [0x5a1c0c, 0xb4421a, 0xe8902c, 0xffd468].forEach((h, i) => { U['uA' + i] = { value: new THREE.Color(h) }; });
    // Halo lumineux au sol sous les lampadaires et citrouilles (la nuit)
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,210,130,1)'); gr.addColorStop(0.45, 'rgba(255,180,90,0.45)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.glowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glowMat, 240);
    this.glow.frustumCulled = false; this.glow.count = 0;
    core.scene.add(this.glow);
    preloadProps().then(gl => { this.build(gl); this.ready = true; this.key = ''; });
  }
  setPalette(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    const S = style(id), U = this.u;
    S.rock.c.forEach((c, i) => U['uR' + i].value.copy(c));
    S.rock.moss.forEach((c, i) => U['uM' + i].value.copy(c));
    S.leaf.c.forEach((c, i) => U['uL' + i].value.copy(c));
    S.bark.forEach((c, i) => U['uB' + i].value.copy(c));
    U.uG1.value.copy(S.grass.col[1]);
    U.uStrata.value = S.rock.strata; U.uMossAmt.value = S.rock.mossAmt;
    this.autumn = S.leaf.autumn;
    this.key = '';
  }
  /** Survivants (au plus 4, objets {x, y}) que le feuillage ne doit pas cacher. */
  setSeeThrough(list) {
    const S = this.u.uSee.value;
    for (let i = 0; i < 4; i++) { const p = list && list[i]; if (p) S[i].set(p.x, p.y, 0, 1); else S[i].w = 0; }
  }
  /* ---------- matériaux ---------- */
  painted(kind, base, opts = {}) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ color: base, roughness: 0.85, metalness: 0 }, opts.std || {}));
    const U = this.u, see = !!opts.see, W = opts.wind;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        ${VARYINGS}
        ${opts.noVC ? '' : 'attribute vec4 color;'}
        uniform float uTime; uniform vec2 uWind; uniform float uWindS; uniform sampler2D tNoise;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vC = ${opts.noVC ? 'vec4(0.55, 0.5, 0.5, 1.0)' : 'color'}; vObj = position * ${(opts.os || 1).toFixed(5)};
          #ifdef USE_INSTANCING
            mat4 gIM = modelMatrix * instanceMatrix;
          #else
            mat4 gIM = modelMatrix;
          #endif
          vWN = normalize(mat3(gIM) * objectNormal);
          #ifdef USE_INSTANCING_COLOR
            vI = instanceColor;
          #else
            vI = vec3(0.5, 0.0, 0.5);
          #endif
          ${W ? `{
            vec3 ip = vec3(gIM[3]);
            vec3 wl = normalize(transpose(mat3(gIM)) * vec3(uWind.x, 0.0, uWind.y));
            float hk = clamp(position.y / ${W.toFixed(2)}, 0.0, 1.4); hk *= hk;
            float gust = smoothstep(0.35, 0.85, texture2D(tNoise, ip.xz / 1100.0 - uWind * uTime * 0.055).r);
            float ph = uTime * 1.6 + ip.x * 0.011 + ip.z * 0.017;
            transformed += wl * (0.02 + gust * 0.08 + sin(ph) * 0.018) * hk * uWindS;
            float fl = hk * (0.4 + vC.r) * (0.6 + gust);
            transformed.x += sin(ph * 2.3 + position.z * 3.0 + position.y * 2.0) * 0.018 * fl;
            transformed.z += cos(ph * 1.9 + position.x * 3.0) * 0.018 * fl;
            transformed.y += sin(ph * 2.7 + position.x * 4.0) * 0.01 * fl;
          }` : ''}`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vWP = (gIM * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        ${COMMON_F}
        uniform vec3 uR0, uR1, uR2, uM0, uM1, uL0, uL1, uL2, uL3, uB0, uB1, uG1, uA0, uA1, uA2, uA3; uniform float uStrata, uMossAmt, uDay;
        ${see ? SEE_F : ''}`)
        .replace('#include <map_fragment>', `
          ${see ? 'seeThrough();' : ''}
          ${opts.std && opts.std.map ? 'vec4 gTx = texture2D(map, vMapUv); diffuseColor.a *= gTx.a;' : 'vec4 gTx = vec4(1.0);'}
          vec3 col = diffuseColor.rgb;
          ${FRAG[kind]}
          diffuseColor.rgb = col;`)
        .replace('#include <color_fragment>', '')
        // feuillage : la normale « sphérique » de la touffe sert des deux côtés des cartes (pas de faces noires),
        // et une lumière diffuse douce simule la lumière qui traverse les feuilles
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          ${opts.fill ? 'normal = normalize(vNormal); nonPerturbedNormal = normal;' : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          ${opts.fill ? `totalEmissiveRadiance += diffuseColor.rgb * ${opts.fill.toFixed(2)} * (0.5 + vC.r) * uDay;` : ''}`);
    };
    m.customProgramCacheKey = () => 'ds-' + kind + (W ? 'w' + W : '') + (see ? 's' : '') + (opts.fill ? 'f' + opts.fill : '') + (opts.noVC ? 'n' : '') + (opts.os || 1);
    return m;
  }
  // Matériau du jeu pour un matériau nommé dans Blender (aussi utilisé par la scène du menu)
  material(name, src, kind) {
    const key = name + (name === 'carbody' ? kind : '');
    if (this.mats[key]) return this.mats[key];
    const P = (k, c, o) => this.painted(k, c, o);
    const srcCol = () => (src && src.color ? src.color.clone() : new THREE.Color(0x888888));
    const leafTex = () => { const t = tex('foliage', true, false); t.flipY = false; return t; };   // UV glTF : origine en haut
    let m;
    switch (name) {
      case 'srock': m = P('rock', 0xffffff); break;
      case 'smoss': m = P('moss', 0xffffff, { std: { roughness: 0.95 } }); break;
      case 'sbark': m = P('bark', 0xffffff); break;
      case 'sbirch': m = P('birch', 0xffffff); break;
      case 'sdead': m = P('dead', 0xffffff); break;
      case 'srings': m = P('rings', 0xffffff); break;
      case 'sleaf': case 'sneedle':
        m = P('leaf', 0xffffff, { wind: 4.5, see: true, fill: 0.15, std: { map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 } });
        break;
      case 'sblob': m = P('blob', 0xffffff, { wind: 4.5, see: true, fill: 0.12, std: { roughness: 0.95 } }); break;
      case 'sflower': m = P('flower', srcCol(), { wind: 3 }); break;
      case 'berry': m = P('paint', 0xc01c24, { std: { roughness: 0.35 } }); break;
      case 'sstem': m = P('stem', 0xf0e4cc); break;
      case 'scap': m = P('cap', 0xffffff); break;
      case 'scactus': m = P('cactus', 0xffffff); break;
      // objets fabriqués : couleurs peintes, pas de textures photo
      case 'wood': m = P('wood', 0xa8784a); break;
      case 'wooddark': m = P('wood', 0x6e4a32); break;
      case 'straw': m = P('wood', 0xc8a070); break;
      case 'concrete': m = P('stone', 0xb4b0a6); break;
      case 'soil': m = P('soil', 0x6a4a30); break;
      case 'metal': m = P('paint', 0x6a727c, { std: { roughness: 0.55, metalness: 0.3 } }); break;
      case 'paint_red': m = P('paint', 0xc0382c); break;
      case 'paint_green': m = P('paint', 0x3e7a4a); break;
      case 'trashbag': m = P('paint', 0x23282c, { std: { roughness: 0.35 } }); break;
      case 'carbody': m = P('paint', CAR_COLORS[kind] || 0xb0302a, { std: { roughness: 0.32, metalness: 0.15 } }); break;
      case 'glass': m = P('paint', 0x2a3e52, { std: { roughness: 0.1, metalness: 0.4 } }); break;
      case 'chrome': m = P('paint', 0xc8ccd0, { std: { roughness: 0.25, metalness: 0.8 } }); break;
      case 'rubber': m = P('paint', 0x1e1e20, { std: { roughness: 0.9 } }); break;
      case 'pumpkin': m = P('paint', 0xe06a1c, { std: { roughness: 0.55 } }); break;
      case 'headlight': m = new THREE.MeshStandardMaterial({ color: 0xf0f0e0, emissive: 0xfff0c0, emissiveIntensity: 0.2 }); break;
      case 'taillight': m = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff1010, emissiveIntensity: 0.15 }); break;
      case 'lampbulb': m = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd890, emissiveIntensity: 0.4 }); this.bulbMat = m; break;
      case 'pumpface': m = new THREE.MeshStandardMaterial({ color: 0x3a2000, emissive: 0xffb030, emissiveIntensity: 0.6 }); this.pumpMat = m; break;
      default: m = P('paint', srcCol());
    }
    this.mats[key] = m;
    return m;
  }
  build(gltf) {
    const sc = gltf.scene;
    sc.updateMatrixWorld(true);
    const roots = {};
    for (const o of sc.children) roots[o.name] = o;
    for (const k of ['carB', 'carC']) if (roots.car) roots[k] = roots.car;
    const inv = new THREE.Matrix4();
    for (const name in roots) {
      const rootO = roots[name], base = name.split('~')[0], detail = base.startsWith('d_');
      inv.copy(rootO.matrixWorld).invert();
      const list = [];
      rootO.traverse(o => {
        if (!o.isMesh) return;
        const mesh = new THREE.InstancedMesh(o.geometry, this.material(o.material.name, o.material, name), CAP);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
        mesh.frustumCulled = false;
        mesh.castShadow = !detail || base === 'd_stone';
        mesh.receiveShadow = !/^s(leaf|needle|blob)$/.test(o.material.name);
        mesh.count = 0; mesh.visible = false;
        this.core.scene.add(mesh);
        const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        local.premultiply(new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE));
        list.push({ mesh, m: local });
      });
      this.parts[name] = list;
      (this.variants[base] = this.variants[base] || []).push(name);
    }
    for (const b in this.variants) this.variants[b].sort();
    this.MB = new THREE.Matrix4(); this.ML = new THREE.Matrix4(); this.Q = new THREE.Quaternion();
    this.PV = new THREE.Vector3(); this.SV = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0); this.CI = new THREE.Color();
  }
  setMap(id, clear = 150) {
    this.setPalette(id);
    if (!this.field || this.field.map !== id || this.field.clear !== clear) { this.field = new PropField(id, clear); this.key = ''; }
  }
  // Une instance de la variante choisie par le hasard de l'objet (couleur d'instance = données pour le shader)
  place(kind, x, z, rot, sc, seed) {
    const vars = this.variants[kind];
    if (!vars) return;
    const name = vars[Math.floor((seed * 7919) % vars.length)];
    const parts = this.parts[name];
    if (this.cnt[name] >= CAP) return;
    const i = this.cnt[name]++;
    const { MB, ML, Q, PV, SV, Y, CI } = this;
    sc *= VIS[kind] || 1;
    Q.setFromAxisAngle(Y, rot); PV.set(x, 0, z); SV.set(sc, sc, sc);
    MB.compose(PV, Q, SV);
    const r1 = (seed * 127.1) % 1, r2 = (seed * 311.7) % 1, r3 = (seed * 53.3) % 1;
    const g = ROCKY[kind] ? r2 : (r2 < this.autumn * (LEAFY[kind] || 0) ? 1 : 0);
    CI.setRGB(r1, g, r3);
    for (const pt of parts) { ML.multiplyMatrices(MB, pt.m); pt.mesh.setMatrixAt(i, ML); pt.mesh.setColorAt(i, CI); }
  }
  /**
   * @param hide  fonction (prop) → true pour masquer un objet (ex. devant le survivant du menu)
   */
  update(hide, ts, ver = 0) {
    if (!this.ready) return;
    const core = this.core, c = core.camT, F = this.field;
    const key = F.map + ':' + Math.floor(c.x / 120) + ':' + Math.floor(c.z / 120) + ':' + Math.round(core.viewHX) + (hide ? 'm' : 'g') + ':' + ver;
    if (key === this.key) return;
    this.key = key;
    for (const k in this.parts) this.cnt[k] = 0;
    this.lights = [];
    this.placed.length = 0;
    let ng = 0;
    const C = F.cell, hx = core.viewHX + 380, hz = core.viewHZ + 420;
    const x0 = Math.floor((c.x - hx) / C), x1 = Math.floor((c.x + hx) / C), z0 = Math.floor((c.z - hz) / C), z1 = Math.floor((c.z + hz) / C);
    const { MB, Q, PV, SV } = this;
    const solids = new Map();
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      for (const pr of F.props(cx, cz)) {
        if (Math.abs(pr.x - c.x) > hx || Math.abs(pr.y - c.z) > hz) continue;
        if (hide && hide(pr)) continue;
        this.placed.push(pr);
        const seed = hash(Math.round(pr.x), Math.round(pr.y), 77);
        // Légère variation de rotation (sauf objets alignés sur les rues)
        const jitter = F.map === 'ville' ? 0 : (seed - 0.5) * 2.4;
        this.place(pr.kind, pr.x, pr.y, -pr.rot + jitter, pr.sc, seed);
        const gk = Math.floor(pr.x / 100) + ',' + Math.floor(pr.y / 100);
        if (!solids.has(gk)) solids.set(gk, []);
        solids.get(gk).push([pr.x, pr.y, (SOLID[pr.kind] || 14) * pr.sc + 10]);
        if (LIGHTS[pr.kind]) {
          this.lights.push(pr);
          if (ng < 240) {
            const lamp = pr.kind === 'lamp';
            PV.set(pr.x, 0.6, pr.y + (lamp ? 24 * pr.sc : 0)); Q.identity(); SV.setScalar(lamp ? 260 : 120);
            MB.compose(PV, Q, SV); this.glow.setMatrixAt(ng++, MB);
          }
        }
      }
    }
    this.details(hide, solids);
    for (const k in this.parts) for (const pt of this.parts[k]) {
      pt.mesh.count = this.cnt[k]; pt.mesh.visible = this.cnt[k] > 0;
      pt.mesh.instanceMatrix.needsUpdate = true; pt.mesh.instanceColor.needsUpdate = true;
    }
    this.glow.count = ng; this.glow.instanceMatrix.needsUpdate = true;
    if (this.nature) this.nature.setProps(this.placed, Math.round(c.x), Math.round(c.z));
  }
  // Détails de sol non solides : déterministes par cellule du monde, jamais dans un décor solide ni dans la base
  details(hide, solids) {
    const D = DETAILS[this.field.map];
    if (!D) return;
    const core = this.core, c = core.camT, C = 64, hx = core.viewHX + 200, hz = core.viewHZ + 240, clear = this.field.clear;
    const city = this.field.map === 'ville';
    const x0 = Math.floor((c.x - hx) / C), x1 = Math.floor((c.x + hx) / C), z0 = Math.floor((c.z - hz) / C), z1 = Math.floor((c.z + hz) / C);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      if (hash(cx, cz, 201) > D.dens) continue;
      const kind = pickW(D.kinds, hash(cx, cz, 202));
      const x = (cx + 0.1 + hash(cx, cz, 203) * 0.8) * C, z = (cz + 0.1 + hash(cx, cz, 204) * 0.8) * C;
      const big = !kind.startsWith('d_');
      if (x * x + z * z < clear * clear) continue;
      if (city) {   // en ville : seulement dans les îlots d'herbe (pas sur la chaussée ni les trottoirs)
        const lx = ((x % CITY_TILE) + CITY_TILE) % CITY_TILE, lz = ((z % CITY_TILE) + CITY_TILE) % CITY_TILE;
        if ((lx > 150 && lx < 362) || (lz > 150 && lz < 362)) continue;
      }
      if (hide && hide({ x, y: z })) continue;
      let blocked = false;
      const gx0 = Math.floor(x / 100), gz0 = Math.floor(z / 100);
      for (let gx = gx0 - 1; gx <= gx0 + 1 && !blocked; gx++) for (let gz = gz0 - 1; gz <= gz0 + 1 && !blocked; gz++) {
        const L = solids.get(gx + ',' + gz);
        if (L) for (const s of L) if ((s[0] - x) ** 2 + (s[1] - z) ** 2 < (s[2] + (big ? 16 : 0)) ** 2) { blocked = true; break; }
      }
      if (blocked) continue;
      const seed = hash(cx, cz, 205);
      this.place(kind, x, z, seed * 6.2832, (big ? 0.7 : 0.85) + hash(cx, cz, 206) * 0.5, seed);
    }
  }
  // Lumières ponctuelles réutilisées pour les sources les plus proches (nuit)
  updateLights(night, px, pz) {
    const core = this.core, pool = core.pool;
    this.u.uDay.value = 1 - Math.min(1, night * 1.2);
    this.glowMat.opacity = Math.min(0.4, night * 0.45);
    this.glow.visible = night > 0.05;
    if (this.bulbMat) this.bulbMat.emissiveIntensity = 0.4 + night * 5;
    if (this.pumpMat) this.pumpMat.emissiveIntensity = 0.6 + night * 4;
    if (night > 0.05 && this.lights.length) {
      this.lights.sort((a, b) => ((a.x - px) ** 2 + (a.y - pz) ** 2) - ((b.x - px) ** 2 + (b.y - pz) ** 2));
      pool.forEach((l, i) => {
        const pr = this.lights[i];
        if (!pr || !l.visible) { l.intensity = 0; return; }
        const lamp = pr.kind === 'lamp';
        l.position.set(pr.x, lamp ? 118 * pr.sc : 18, pr.y + (lamp ? 24 * pr.sc : 0));
        l.color.setHex(lamp ? 0xffc46b : 0xff8a2a);
        l.distance = lamp ? 380 : 200;
        l.intensity = night * (lamp ? 9 : 6);
      });
    } else for (const l of pool) l.intensity = 0;
  }
}

/* ---------- Peinture de chaque matériau (fragment) ---------- */
const FRAG = {
  // Roche : facettes, arêtes éclaircies, creux sombres, strates, fissures, mousse sur le dessus
  rock: `
    float n = tri(vObj * 0.55, vWN, 0) * 0.6 + tri(vObj * 1.6, vWN, 1) * 0.4;
    vec3 r = mix(uR0, uR1, smoothstep(0.15, 0.75, n * 0.7 + vC.g * 0.45 + (vI.r - 0.5) * 0.25));
    float facet = dot(vWN, normalize(vec3(-0.6, 0.75, 0.25)));
    r = mix(r, uR2, clamp(smoothstep(0.58, 0.95, vC.r) * 0.7 + smoothstep(0.55, 0.95, facet) * 0.2, 0.0, 1.0));
    r *= mix(0.62, 1.0, smoothstep(0.08, 0.5, vC.r));
    float band = fract(vObj.y * 5.5 + n * 0.8);
    r *= 1.0 + (smoothstep(0.42, 0.5, band) - smoothstep(0.9, 0.98, band) - 0.4) * 0.18 * uStrata;
    r = mix(r, r * vec3(1.1, 0.94, 0.8), uStrata * smoothstep(0.3, 0.8, tri(vObj * 0.3, vWN, 2)) * 0.5);
    float ck = abs(tri(vObj * 0.9 + 3.1, vWN, 2) - 0.5);
    float crack = (1.0 - smoothstep(0.004, 0.024, ck)) * smoothstep(0.45, 0.6, tri(vObj * 0.4, vWN, 3));
    r *= 1.0 - crack * 0.55;
    float mn = tri(vObj * 1.4 + 1.7, vWN, 3), mp = tri(vObj * 0.5 + 5.3, vWN, 0);
    float moss = smoothstep(0.62, 0.9, vWN.y + (mn - 0.5) * 0.9) * smoothstep(0.35, 0.6, mp + (vI.g - 0.5) * 0.5) * uMossAmt * step(0.3, vI.g);
    vec3 mc = mix(uM0, uM1, smoothstep(0.25, 0.85, mn * 0.6 + vC.r * 0.4));
    col = mix(r, mc, moss);
    col *= 0.93 + 0.14 * vI.b;`,
  moss: `
    float mn = tri(vObj * 2.2, vWN, 3);
    col = mix(uM0, uM1, smoothstep(0.2, 0.8, mn * 0.7 + vWN.y * 0.3));`,
  // Écorce : stries verticales peintes, creux sombres, un peu de mousse sur le dessus des branches
  bark: `
    float ang = atan(vObj.x, vObj.z);
    float s1 = texture2D(tNoise, vec2(ang * 0.32, vObj.y * 0.09)).b, s2 = texture2D(tNoise, vec2(ang * 0.9, vObj.y * 0.3) + 0.4).a;
    col = mix(uB0, uB1, smoothstep(0.25, 0.8, s1 * 0.65 + s2 * 0.35));
    col *= mix(0.68, 1.12, smoothstep(0.15, 0.75, vC.r));
    col *= 1.0 - (1.0 - smoothstep(0.0, 0.05, abs(s2 - 0.5))) * 0.3;
    col = mix(col, uM0 * 1.1, smoothstep(0.6, 0.92, vWN.y) * 0.5);
    col *= 0.92 + 0.16 * vI.b;`,
  birch: `
    float ang = atan(vObj.x, vObj.z);
    float s = texture2D(tNoise, vec2(ang * 0.7, vObj.y * 1.3)).a;
    col = mix(vec3(0.72, 0.7, 0.64), vec3(0.95, 0.93, 0.86), smoothstep(0.3, 0.8, vC.r));
    col = mix(col, vec3(0.06, 0.05, 0.05), smoothstep(0.74, 0.8, s) * 0.85);`,
  dead: `
    float ang = atan(vObj.x, vObj.z);
    float s1 = texture2D(tNoise, vec2(ang * 0.35, vObj.y * 0.12)).b;
    col = mix(uB0 * vec3(0.85, 0.85, 0.95), uB1 * vec3(0.9, 0.9, 1.0), smoothstep(0.25, 0.8, s1));
    col *= mix(0.66, 1.15, smoothstep(0.15, 0.75, vC.r));`,
  // Cernes de la souche (vC.r = rayon relatif)
  rings: `
    float rr = vC.r + (tri(vObj * 3.0, vWN, 0) - 0.5) * 0.06;
    float ring = smoothstep(0.3, 0.5, abs(fract(rr * 7.0) - 0.5));
    col = mix(vec3(0.78, 0.56, 0.32), vec3(0.55, 0.36, 0.2), ring * 0.6);
    col = mix(col, uB0, smoothstep(0.88, 0.97, vC.r));`,
  // Feuillage : dégradé cœur → surface → sommet, valeur peinte de l'atlas, reflets clairs, automne
  leaf: `
    vec3 L0 = uL0, L1 = uL1, L2 = uL2, L3 = uL3;
    if (vI.g > 0.5) { L0 = uA0; L1 = uA1; L2 = uA2; L3 = uA3; }
    float lum = gTx.r, dep = vC.r, hgt = vC.b;
    col = mix(L0, L1, smoothstep(0.05, 0.75, dep * 0.75 + hgt * 0.35));
    col = mix(col, L2, smoothstep(0.5, 1.05, hgt * 0.6 + dep * 0.35 + (vC.g - 0.5) * 0.35));
    col *= 0.66 + 0.48 * lum;
    col *= mix(0.55, 1.08, smoothstep(0.0, 0.85, hgt * 0.7 + dep * 0.3));
    col = mix(col, L3, smoothstep(0.88, 1.0, lum) * smoothstep(0.5, 1.0, hgt) * 0.45);
    col = mix(col, col * vec3(1.1, 1.04, 0.8), smoothstep(0.6, 1.0, vI.r) * 0.6);
    col = mix(col, col * vec3(0.86, 0.98, 1.08), smoothstep(0.4, 0.0, vI.r) * 0.6);`,
  blob: `
    vec3 L0 = uL0, L1 = uL1;
    if (vI.g > 0.5) { L0 = uA0; L1 = uA1; }
    col = mix(L0 * 0.75, L1 * 0.7, smoothstep(0.1, 1.0, vC.b));`,
  flower: `col *= 0.85 + 0.3 * vC.g;`,
  stem: `col *= 0.8 + 0.25 * vC.g;`,
  cap: `
    col = mix(vec3(0.55, 0.05, 0.03), vec3(0.85, 0.15, 0.06), smoothstep(-0.2, 1.0, vWN.y));
    col = mix(col, vec3(0.95, 0.92, 0.85), step(0.5, vC.r));`,
  cactus: `
    float n = tri(vObj * 2.0, vWN, 1);
    col = mix(vec3(0.08, 0.22, 0.07), vec3(0.28, 0.48, 0.13), smoothstep(0.25, 0.85, vC.r * 0.7 + n * 0.3));
    col = mix(col, vec3(0.5, 0.62, 0.22), smoothstep(0.78, 1.0, vC.r) * 0.5);`,
  // Bois travaillé : veines, dessus plus clair
  wood: `
    float g = texture2D(tNoise, vec2(vObj.x * 0.25 + vObj.z * 0.05, vObj.y * 4.0 + vObj.z * 3.0)).b;
    col *= 0.76 + 0.36 * smoothstep(0.2, 0.85, g);
    col *= 0.9 + 0.15 * vWN.y;`,
  stone: `
    float n = tri(vObj * 1.2, vWN, 0) * 0.6 + tri(vObj * 4.0, vWN, 1) * 0.4;
    col *= 0.78 + 0.32 * n;
    float moss = smoothstep(0.6, 0.85, vWN.y + (tri(vObj * 2.0, vWN, 3) - 0.5) * 0.8) * 0.8 * uMossAmt;
    col = mix(col, mix(uM0, uM1, n), moss);`,
  soil: `
    float n = tri(vObj * 2.5, vWN, 1);
    col *= 0.75 + 0.4 * n;
    col = mix(col, uG1, smoothstep(0.6, 0.8, tri(vObj * 1.5, vWN, 3)) * 0.6);`,
  // Peinture : légère variation au pinceau
  paint: `
    float n = tri(vObj * 1.5, vWN, 1) * 0.6 + tri(vObj * 5.0, vWN, 3) * 0.4;
    col *= 0.88 + 0.22 * n;
    col *= 0.92 + 0.12 * vWN.y;`,
};
