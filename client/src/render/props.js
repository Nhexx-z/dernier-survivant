// Décors 3D (modèles Blender) : un maillage instancié par pièce de chaque type d'objet, reconstruit quand la
// caméra change de zone. Les matériaux nommés dans Blender reçoivent ici les textures PBR du jeu ; le feuillage
// ondule au vent (shader).
import * as THREE from 'three';
import { PropField, LIGHTS } from '../../../shared/obstacles.js';
import { hash } from '../../../shared/rng.js';
import { model, tex } from './assets.js';
import { SCALE } from './survivor.js';

const CAP = 180;
const FOLIAGE = { leaves: 1, bushleaves: 1, deadleaves: 1, pine: 1, fern: 1 };
const CAR_COLORS = { car: 0x7a1414, carB: 0x1c3a66, carC: 0xb8901c };

let loadP = null;
export function preloadProps() { if (!loadP) loadP = model('props'); return loadP; }

export class Props {
  constructor(core) {
    this.core = core;
    this.parts = {};
    this.key = '';
    this.lights = [];
    this.field = null;
    this.ready = false;
    this.uWind = { value: 0 };
    this.mats = {};
    // Halo lumineux au sol sous les lampadaires et citrouilles (la nuit)
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,210,130,1)'); gr.addColorStop(0.45, 'rgba(255,180,90,0.45)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.glowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glowMat, 240);
    this.glow.frustumCulled = false; this.glow.count = 0;
    core.scene.add(this.glow);
    preloadProps().then(g => { this.build(g); this.ready = true; this.key = ''; });
  }
  // Matériau du jeu pour un matériau nommé dans Blender
  material(name, src, kind) {
    const key = name + (name === 'carbody' ? kind : '');
    if (this.mats[key]) return this.mats[key];
    const pbr = (t, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ map: o.map || tex(t + '_c'), normalMap: tex(t + '_n'), roughnessMap: tex(t + '_m'), aoMap: tex(t + '_m'), aoMapIntensity: 0.7, roughness: 1 }, o));
    const flat = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.7 }, o));
    let m;
    switch (name) {
      case 'bark': m = pbr('bark'); break;
      case 'deadbark': m = pbr('bark', { color: 0x9a948c }); break;
      case 'straw': m = pbr('bark', { color: 0xd8b088 }); break;
      case 'rock': m = pbr('rock'); break;
      case 'sandrock': m = pbr('rock', { color: 0xe8c898 }); break;
      case 'moss': m = pbr('moss'); break;
      case 'soil': m = pbr('dirt'); break;
      case 'wood': m = pbr('wood'); break;
      case 'wooddark': m = pbr('wood', { color: 0x8a7060 }); break;
      case 'stumptop': m = pbr('wood', { color: 0xe0c8a0 }); break;
      case 'concrete': m = pbr('concrete'); break;
      case 'cactus': m = pbr('cactus'); break;
      case 'metal': m = pbr('paint', { map: tex('paint_white_c'), color: 0x55585e, metalness: 0.55 }); break;
      case 'trashbag': m = flat(0x141414, { roughness: 0.35 }); break;
      case 'carbody': m = new THREE.MeshPhysicalMaterial({ color: CAR_COLORS[kind] || 0x7a1414, roughness: 0.35, metalness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.12 }); break;
      case 'glass': m = flat(0x0c1218, { roughness: 0.05, metalness: 0.6 }); break;
      case 'chrome': m = flat(0xb0b4b8, { roughness: 0.2, metalness: 1 }); break;
      case 'rubber': m = flat(0x121212, { roughness: 0.9 }); break;
      case 'headlight': m = flat(0xf0f0e0, { emissive: 0xfff0c0, emissiveIntensity: 0.2 }); break;
      case 'taillight': m = flat(0x8a0a0a, { emissive: 0xff1010, emissiveIntensity: 0.15 }); break;
      case 'lampbulb': m = flat(0xfff0c0, { emissive: 0xffd890, emissiveIntensity: 0.4 }); this.bulbMat = m; break;
      case 'pumpface': m = flat(0x3a2000, { emissive: 0xffb030, emissiveIntensity: 0.6 }); this.pumpMat = m; break;
      case 'pumpkin': m = flat(0xc0581a, { roughness: 0.55 }); break;
      default: {
        if (name.startsWith('paint_')) m = pbr('paint', { map: tex(name + '_c') });
        else if (FOLIAGE[name]) {
          m = new THREE.MeshStandardMaterial({ map: tex(name + '_c'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: false });
          if (name === 'pine') m.color.setRGB(1.7, 1.7, 1.6);
          const wind = this.uWind;
          m.onBeforeCompile = sh => {
            sh.uniforms.uWind = wind;
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;')
              .replace('#include <begin_vertex>', `#include <begin_vertex>
                #ifdef USE_INSTANCING
                  vec3 ip = vec3(instanceMatrix[3]);
                #else
                  vec3 ip = vec3(0.0);
                #endif
                float hk = clamp(transformed.y / 5.0, 0.0, 1.0); hk *= hk;
                float ph = uWind * 1.3 + ip.x * 0.01 + ip.z * 0.013;
                transformed.x += (sin(ph) * 0.12 + sin(ph * 2.7 + transformed.z * 2.0) * 0.04) * hk;
                transformed.z += (cos(ph * 0.8) * 0.08 + sin(ph * 3.1 + transformed.x * 2.0) * 0.04) * hk;`);
          };
        } else {
          const c = src && src.color ? src.color.clone() : new THREE.Color(0x888888);
          m = flat(c);
        }
      }
    }
    this.mats[key] = m;
    return m;
  }
  build(gltf) {
    const sc = gltf.scene;
    sc.updateMatrixWorld(true);
    const kinds = {};
    for (const o of sc.children) kinds[o.name] = o;
    for (const k of ['car', 'carB', 'carC']) if (kinds.car) kinds[k] = kinds.car;
    const inv = new THREE.Matrix4();
    for (const kind in kinds) {
      const rootO = kinds[kind];
      inv.copy(rootO.matrixWorld).invert();
      const list = [];
      rootO.traverse(o => {
        if (!o.isMesh) return;
        const m = this.material(o.material.name, o.material, kind);
        const geo = o.geometry;
        if (m.aoMap && geo.attributes.uv && !geo.attributes.uv1) geo.setAttribute('uv1', geo.attributes.uv);
        const mesh = new THREE.InstancedMesh(geo, m, CAP);
        mesh.frustumCulled = false;
        const fol = FOLIAGE[o.material.name];
        mesh.castShadow = true; mesh.receiveShadow = !fol || true;
        mesh.count = 0; mesh.visible = false;
        this.core.scene.add(mesh);
        const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        local.premultiply(new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE));
        list.push({ mesh, m: local });
      });
      this.parts[kind] = list;
    }
    this.MB = new THREE.Matrix4(); this.ML = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.PV = new THREE.Vector3(); this.SV = new THREE.Vector3(); this.Y = new THREE.Vector3(0, 1, 0);
  }
  setMap(id, clear = 150) {
    if (!this.field || this.field.map !== id || this.field.clear !== clear) { this.field = new PropField(id, clear); this.key = ''; }
  }
  /**
   * @param hide  fonction (prop) → true pour masquer un objet (ex. devant le survivant du menu)
   */
  update(hide, ts, ver = 0) {
    if (ts !== undefined) this.uWind.value = ts;
    if (!this.ready) return;
    const core = this.core, c = core.camT, F = this.field;
    const key = F.map + ':' + Math.floor(c.x / 120) + ':' + Math.floor(c.z / 120) + ':' + Math.round(core.viewHX) + (hide ? 'm' : 'g') + ':' + ver;
    if (key === this.key) return;
    this.key = key;
    const cnt = {};
    for (const k in this.parts) cnt[k] = 0;
    this.lights = [];
    let ng = 0;
    const C = F.cell, hx = core.viewHX + 380, hz = core.viewHZ + 420;
    const x0 = Math.floor((c.x - hx) / C), x1 = Math.floor((c.x + hx) / C), z0 = Math.floor((c.z - hz) / C), z1 = Math.floor((c.z + hz) / C);
    const { MB, ML, Q, PV, SV, Y } = this;
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      for (const pr of F.props(cx, cz)) {
        if (Math.abs(pr.x - c.x) > hx || Math.abs(pr.y - c.z) > hz) continue;
        if (hide && hide(pr)) continue;
        const parts = this.parts[pr.kind];
        if (!parts || cnt[pr.kind] >= CAP) continue;
        const i = cnt[pr.kind]++;
        // Légère variation de rotation (sauf objets alignés sur les rues)
        const jitter = F.map === 'ville' ? 0 : (hash(cx, cz, 77) - 0.5) * 2.4;
        Q.setFromAxisAngle(Y, -pr.rot + jitter); PV.set(pr.x, 0, pr.y); SV.set(pr.sc, pr.sc, pr.sc);
        MB.compose(PV, Q, SV);
        for (const pt of parts) { ML.multiplyMatrices(MB, pt.m); pt.mesh.setMatrixAt(i, ML); }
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
    for (const k in this.parts) for (const pt of this.parts[k]) { pt.mesh.count = cnt[k]; pt.mesh.visible = cnt[k] > 0; pt.mesh.instanceMatrix.needsUpdate = true; }
    this.glow.count = ng; this.glow.instanceMatrix.needsUpdate = true;
  }
  // Lumières ponctuelles réutilisées pour les sources les plus proches (nuit)
  updateLights(night, px, pz) {
    const core = this.core, pool = core.pool;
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
