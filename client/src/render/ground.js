// Sol peint à la main : aucune texture photo répétée. Le shader compose la palette du lieu (style.js) avec
// le champ de végétation (nature.js) : herbe dense plus sombre, plaques claires, zones chaudes ou fraîches,
// coups de pinceau orientés, chemins de terre avec cailloux, feuilles mortes en forêt, rides de sable au désert.
// Le relief (collines douces, creux des chemins) est peint par les normales : le sol reste plat pour le gameplay.
import * as THREE from 'three';
import { CITY_TILE } from '../../../shared/obstacles.js';
import { NOISE_GLSL } from './nature.js';
import { style } from './style.js';

const GROUND_S = 9000;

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
  constructor(core, nature) {
    this.core = core; this.nature = nature;
    const geo = new THREE.PlaneGeometry(GROUND_S, GROUND_S, 1, 1).rotateX(-Math.PI / 2);
    this.mask = cityMask();
    nature.setCityMask(this.mask);
    const U = this.u = Object.assign({}, nature.u, { tCity: { value: this.mask }, uBio: { value: new THREE.Vector4() }, uLow: { value: 0 } });
    for (const k of ['G0', 'G1', 'G2', 'G3', 'G4', 'S0', 'S1', 'S2', 'Peb', 'A0', 'A1', 'A2', 'W0', 'W1']) U['u' + k] = { value: new THREE.Color() };
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
    this.mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vW;
        uniform sampler2D tField, tProp, tNoise, tCity; uniform vec3 uFO, uPO; uniform vec2 uWind; uniform vec4 uBio; uniform float uLow;
        uniform vec3 uG0, uG1, uG2, uG3, uG4, uS0, uS1, uS2, uPeb, uA0, uA1, uA2, uW0, uW1;
        ${NOISE_GLSL}
        vec3 gN;
        float nT(vec2 p, int c){ vec4 v = texture2D(tNoise, p); return c == 0 ? v.r : c == 1 ? v.g : c == 2 ? v.b : v.a; }
        float relief(vec2 p){ return texture2D(tNoise, p / 2600.0).r * 90.0 + texture2D(tNoise, p / 640.0 + 0.5).g * 16.0; }`)
        .replace('#include <map_fragment>', `
          vec2 p = vW;
          vec4 F = texture2D(tField, (p - uFO.xy) / uFO.z + 0.5);
          vec4 PR = texture2D(tProp, (p - uPO.xy) / uPO.z + 0.5);
          // coups de pinceau : bruit étiré, orienté selon un champ d'angles qui tourne lentement
          float fa = texture2D(tNoise, p / 5200.0).g * 12.566;
          vec2 sp = mat2(cos(fa), -sin(fa), sin(fa), cos(fa)) * p;
          float st = texture2D(tNoise, sp * vec2(1.0 / 170.0, 1.0 / 640.0)).b * 0.55 + texture2D(tNoise, sp * vec2(1.0 / 52.0, 1.0 / 200.0) + 0.37).a * 0.45;
          float big = texture2D(tNoise, p / 4100.0).r, mid = texture2D(tNoise, p / 1300.0 + 0.31).g;
          float dens = F.r;
          // herbe : sombre sous les touffes denses, plus claire là où elle est rase
          vec3 g = mix(uG2, uG1, smoothstep(0.0, 0.5, dens));
          g = mix(g, uG0, smoothstep(0.35, 0.9, dens) * 0.85);
          g = mix(g, uG3, smoothstep(0.56, 0.8, F.b) * 0.35);
          g = mix(g, uG4, smoothstep(0.44, 0.22, F.b) * 0.3);
          g *= 0.84 + 0.32 * st;
          g *= 0.94 + 0.12 * smoothstep(0.4, 0.8, big);
          // terre : chemins, plaques nues, pied des arbres
          vec3 s = mix(uS0, uS1, smoothstep(0.2, 0.75, st * 0.7 + mid * 0.45));
          s = mix(s, uS2, smoothstep(0.72, 1.0, F.a) * smoothstep(0.3, 0.75, st) * 0.75);
          vec2 q = p / 9.0, gc = floor(q), gf = fract(q);
          float ph = nHash(gc);
          vec2 pc = vec2(nHash(gc + 1.3), nHash(gc + 7.9)) * 0.5 + 0.25;
          float prr = mix(0.13, 0.26, nHash(gc + 3.3));
          vec2 pdv = (gf - pc) * vec2(1.0, 1.25);
          float peb = (1.0 - smoothstep(prr * 0.75, prr, length(pdv))) * step(0.8, ph);
          float pebSh = (1.0 - smoothstep(prr * 0.8, prr * 1.35, length(pdv - vec2(0.06, -0.08)))) * step(0.8, ph);
          float pebL = smoothstep(prr, 0.0, length(pdv + vec2(0.05, -0.06)));
          float onSoil = smoothstep(0.3, 0.75, F.a);
          s *= 1.0 - pebSh * 0.35 * onSoil;
          s = mix(s, uPeb * (0.72 + 0.3 * pebL) * (0.85 + 0.3 * nHash(gc + 5.1)), peb * onSoil);
          float dirt = smoothstep(0.3, 0.62, F.a + (st - 0.5) * 0.35);
          float rim = smoothstep(0.1, 0.32, F.a) * (1.0 - smoothstep(0.32, 0.6, F.a));
          vec3 col = mix(g, s, dirt);
          col *= 1.0 - rim * 0.22;
          // feuilles mortes (forêt) et brindilles
          if (uBio.y > 0.0) {
            vec2 lq = p / 5.5, lc = floor(lq), lf = fract(lq);
            float lh = nHash(lc + 9.1), la = nHash(lc + 8.8) * 6.2832;
            vec2 ld = mat2(cos(la), -sin(la), sin(la), cos(la)) * (lf - (vec2(nHash(lc + 2.2), nHash(lc + 5.5)) * 0.5 + 0.25));
            float leaf = 1.0 - smoothstep(0.75, 1.0, length(ld * vec2(3.0, 5.5)));
            vec3 lcol = mix(vec3(0.42, 0.18, 0.05), vec3(0.6, 0.38, 0.1), nHash(lc + 4.4));
            lcol = mix(lcol, vec3(0.3, 0.1, 0.04), step(0.72, nHash(lc + 6.6)));
            float patchL = smoothstep(0.5, 0.75, texture2D(tNoise, p / 520.0 + 0.13).a * 0.7 + texture2D(tNoise, p / 130.0 + 0.4).r * 0.3 + dirt * 0.4);
            float amt = leaf * step(1.0 - 0.7 * patchL, lh) * uBio.y * (0.3 + 0.7 * (1.0 - dens)) * (0.25 + 0.75 * patchL);
            col = mix(col, lcol * (0.75 + 0.4 * st), amt);
          }
          // ville : asphalte peint, trottoirs dallés, marquages usés
          if (uBio.z > 0.5) {
            vec4 pm = texture2D(tCity, p / ${CITY_TILE.toFixed(1)});
            vec3 asp = mix(uA0, uA1, st); asp = mix(asp, uA2, smoothstep(0.66, 0.9, mid) * 0.45);
            asp *= 1.0 - (1.0 - smoothstep(0.0, 0.012, abs(texture2D(tNoise, p / 380.0).b - 0.5))) * smoothstep(0.5, 0.7, mid) * 0.45;
            vec2 tg = fract(p / 18.0);
            float joint = max(1.0 - smoothstep(0.0, 0.06, tg.x), 1.0 - smoothstep(0.0, 0.06, tg.y));
            vec3 walk = mix(uW0, uW1, 0.25 + st * 0.6) * (0.92 + 0.16 * nHash(floor(p / 18.0)));
            walk *= 1.0 - joint * 0.28;
            float b0 = pm.r, b1 = pm.g * (1.0 - pm.r);
            col = asp * b0 + walk * b1 + col * max(0.0, 1.0 - b0 - b1);
            float wear = smoothstep(0.25, 0.75, texture2D(tNoise, p / 40.0).a);
            col = mix(col, vec3(0.8, 0.78, 0.72), pm.b * (0.55 + 0.45 * wear));
            col = mix(col, vec3(0.85, 0.55, 0.08), pm.a * (0.55 + 0.45 * wear));
          }
          // désert : dunes peintes (pente douce au vent, versant abrupt à l'ombre, crête claire) et rides de sable
          vec2 dG = vec2(0.0);
          if (uBio.x > 0.0) {
            float warp = texture2D(tNoise, p / 3000.0).g * 2.4 + texture2D(tNoise, p / 900.0 + 0.2).r * 0.45;
            float du = dot(p, uWind) / 420.0 + warp, saw = fract(du);
            float amp = (0.35 + 0.65 * smoothstep(0.2, 0.6, texture2D(tNoise, p / 2600.0 + 0.6).b)) * uBio.x;
            float lee = smoothstep(0.76, 0.8, saw) * (1.0 - smoothstep(0.9, 1.0, saw));
            float crest = smoothstep(0.66, 0.78, saw) * (1.0 - smoothstep(0.78, 0.81, saw));
            col *= mix(1.0, 0.84 + 0.22 * smoothstep(0.0, 0.76, saw), amp);
            col = mix(col, col * vec3(0.78, 0.66, 0.64), lee * 0.6 * amp);
            col = mix(col, col * vec3(1.1, 1.07, 1.0), crest * 0.7 * amp);
            float rp = sin(dot(p, uWind) * 0.17 + warp * 10.0 + st * 2.5);
            col *= 1.0 + rp * 0.06 * (1.0 - lee) * uBio.x;
            dG = uWind * (saw < 0.8 ? 0.07 : -0.3) * amp;
          }
          // ombre douce au pied des décors
          col *= 1.0 - PR.g * 0.32 - PR.r * 0.18;
          // relief peint : collines douces, creux des chemins, rides de sable
          vec2 grad = vec2(0.0);
          if (uLow < 0.5) {   // qualité basse : pas de relief peint (8 lectures de texture en moins)
            float e = 8.0, h0 = relief(p);
            grad = vec2(relief(p + vec2(e, 0.0)) - h0, relief(p + vec2(0.0, e)) - h0) / e;
            vec2 fu = (p - uFO.xy) / uFO.z + 0.5, fe = vec2(4.0 / uFO.z, 0.0);
            grad -= vec2(texture2D(tField, fu + fe.xy).a - F.a, texture2D(tField, fu + fe.yx).a - F.a) * 0.9;
          }
          grad += dG;
          if (uBio.x > 0.0) { float ph2 = dot(p, uWind) * 0.11 + mid * 22.0 + st * 2.0; grad += uWind * cos(ph2) * 0.22 * uBio.x; }
          gN = normalize(vec3(-grad.x, 1.0, -grad.y));
          diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
    };
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.receiveShadow = true;
    core.scene.add(this.mesh);
    this.mapId = '';
  }
  preload() { return Promise.resolve(); }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    const S = style(id), U = this.u;
    S.ground.forEach((c, i) => U['uG' + i].value.copy(c));
    S.soil.forEach((c, i) => U['uS' + i].value.copy(c));
    U.uPeb.value.copy(S.pebble);
    if (S.asphalt) { S.asphalt.forEach((c, i) => U['uA' + i].value.copy(c)); S.walk.forEach((c, i) => U['uW' + i].value.copy(c)); }
    U.uBio.value.set(id === 'desert' ? 1 : 0, S.grass.litter || 0, id === 'ville' ? 1 : 0, 0);
  }
  update() {
    const c = this.core.camT;
    this.u.uLow.value = this.core.qualityId === 'low' ? 1 : 0;
    this.mesh.position.set(Math.round(c.x / 512) * 512, 0, Math.round(c.z / 512) * 512);
  }
}
