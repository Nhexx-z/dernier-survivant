// Survivant 3D : modèle Blender riggé (glTF), animations squelettiques mélangées (jambes : repos/course ;
// buste : visée pistolet ou arme longue ; roulade ; à terre). Les hanches suivent la direction de course et
// le buste reste orienté vers la visée. L'arme est placée chaque image dans les mains.
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { model, normClip } from './assets.js';
import { LOOKS } from '../../../shared/data.js';

/**
 * Liseré de lumière sur les contours (lisibilité des personnages dans l'herbe et la nuit).
 * Ajouté au shader standard ; s'enchaîne avec un éventuel onBeforeCompile existant.
 */
export function addRim(mat, color, k) {
  const prev = mat.onBeforeCompile, rim = new THREE.Color(color).multiplyScalar(k);
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uRim = { value: rim };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimK = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += uRim * diffuseColor.rgb * smoothstep(0.45, 1.0, rimK) * 1.6;`);
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => key() + '|rim';
}

export const SCALE = 28.5; // 1 mètre (Blender) = 28,5 unités de jeu
// La lecture des clips de marche et de course suit la vitesse réelle du personnage : les pieds restent posés au
// sol. La distance par cycle est mesurée sur le clip lui-même (pied d'appui), donc juste pour chaque gabarit.
const RUN_ST = 0.22, WALK_ST = 0.6; // part du cycle où le pied gauche est au sol (depuis la phase 0)
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LOWER = new Set(['root', 'hips', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR']);
const UP = new THREE.Vector3(0, 1, 0);
const WEAPON = { blaster: 'pistol', shotgun: 'shotgun', flame: 'flamer' };
const MUZZLE = { pistol: 0.17, shotgun: 0.69, flamer: 0.68 };

let weaponsP = null;
function weapons() { if (!weaponsP) weaponsP = model('weapons'); return weaponsP; }
export function preloadSurvivor(id) { return Promise.all([model('survivor_' + id), weapons()]); }

function splitClip(clip, lower) {
  const c = clip.clone();
  c.tracks = c.tracks.filter(t => LOWER.has(t.name.split('.')[0]) === lower);
  c.name = clip.name + (lower ? '_lo' : '_up');
  return c;
}

// Une instance de personnage (un modèle + son mélangeur d'animations)
class Rig {
  constructor(gltf) {
    this.obj = skClone(gltf.scene);
    this.obj.scale.setScalar(SCALE);
    this.mats = [];
    this.obj.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        o.material = o.material.clone();
        o.material.envMapIntensity = 1;
        o.material.side = THREE.DoubleSide; // vêtements en couches simples : l'intérieur des manches reste visible
        addRim(o.material, 0xffe2b0, 0.55);
        this.mats.push(o.material);
        o.frustumCulled = false;
      }
    });
    this.bone = {};
    this.obj.traverse(o => { if (o.isBone) this.bone[o.name] = o; });

    this.mixer = new THREE.AnimationMixer(this.obj);
    const C = {};
    for (const c of gltf.animations) C[c.name] = normClip(c);
    const act = (clip, loop = true) => {
      const a = this.mixer.clipAction(clip);
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = true;
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      return a;
    };
    this.a = {
      idleLo: act(splitClip(C.idle, true)), runLo: act(splitClip(C.run, true)), walkLo: act(splitClip(C.walk || C.run, true)),
      pistolUp: act(splitClip(C.aim_pistol, false)), rifleUp: act(splitClip(C.aim_rifle, false)),
      idleUp: act(splitClip(C.idle, false)),
      dodge: act(C.dodge, false), down: act(C.down),
      menuP: act(C.menu_pistol), menuR: act(C.menu_rifle),
    };
    this.runM = this.stride(this.a.runLo, RUN_ST);
    this.walkM = C.walk ? this.stride(this.a.walkLo, WALK_ST) : this.runM;
    this.a.dodge.paused = true;
    // marche et course partagent une même phase (pilotée par la distance parcourue)
    this.a.runLo.timeScale = 0; this.a.walkLo.timeScale = 0;
    this.w = {};
  }
  // Distance parcourue par cycle (m), lue sur le clip : déplacement de l'avant-pied gauche (posé) pendant son appui
  stride(a, st) {
    const foot = this.bone.toeL || this.bone.footL, d = a.getClip().duration, P = [];
    if (!foot) return 2;
    a.setEffectiveWeight(1);
    for (const ph of [st * 0.15, st * 0.75]) {
      a.time = ph * d; this.mixer.update(0); this.obj.updateMatrixWorld(true);
      P.push(foot.getWorldPosition(new THREE.Vector3()));
    }
    a.setEffectiveWeight(0); a.time = 0; this.mixer.update(0);
    return Math.hypot(P[1].x - P[0].x, P[1].z - P[0].z) / SCALE / (st * 0.6);
  }
  weights(w) {
    for (const k in this.a) {
      const v = w[k] || 0;
      if (this.w[k] !== v) { this.a[k].setEffectiveWeight(v); this.w[k] = v; }
    }
  }
}

const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
const G1 = new THREE.Vector3(), G2 = new THREE.Vector3(), G3 = new THREE.Vector3(), G4 = new THREE.Vector3(), G5 = new THREE.Vector3();
const J1 = new THREE.Vector3(), J2 = new THREE.Vector3(), J3 = new THREE.Vector3(), J4 = new THREE.Vector3();
const GR = new THREE.Vector3(), WR = new THREE.Vector3(), WUP = new THREE.Vector3(), WFW = new THREE.Vector3();
// Centre du cercle passant par a, b, c (null si alignés)
function circumcenter(a, b, c, out) {
  const ab = G1.subVectors(b, a), ac = G2.subVectors(c, a), n = G3.crossVectors(ab, ac), n2 = n.lengthSq();
  if (n2 < 1e-12) return null;
  const t = G4.crossVectors(n, ab).multiplyScalar(ac.lengthSq()).add(G5.crossVectors(ac, n).multiplyScalar(ab.lengthSq()));
  return out.copy(a).addScaledVector(t, 1 / (2 * n2));
}

export class Survivor {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.rigs = {};
    this.rig = null;
    this.look = null; this.kit = null; this.base = 1;
    this.held = 'pistol';
    this.st = { run: 0, lx: 0, lz: 0, yawOff: 0, dodge: 0, dodgeA: 0, dashed: false, back: false, spd: 0, ph: 0, lean: 0, dn: 0 };
    // Armes (gabarits partagés, clonés par instance)
    this.wep = {};
    weapons().then(g => {
      for (const name of ['pistol', 'shotgun', 'flamer', 'rocket', 'tanks']) {
        const src = g.scene.getObjectByName(name);
        if (!src) continue;
        const o = src.clone();
        o.position.set(0, 0, 0); o.rotation.set(0, 0, 0);
        o.scale.setScalar(SCALE);
        o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
        o.visible = false;
        scene.add(o);
        this.wep[name] = o;
      }
      this.kit = null;
    });
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    this.flash.visible = false;
    this.flashL = new THREE.Mesh(new THREE.PlaneGeometry(22, 9), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    this.flashL.visible = false;
    scene.add(this.flash, this.flashL);
    // Aura de rage au sol
    this.aura = new THREE.Mesh(new THREE.RingGeometry(22, 29, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.aura.visible = false;
    // Anneau de couleur du joueur (multijoueur)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(15, 18, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
    this.ring.position.y = 0.8; this.ring.visible = false;
    this.root.add(this.ring);
    scene.add(this.aura);
    this.root.visible = false;
    this.muzzleW = new THREE.Vector3();
  }
  setLook(id) {
    if (this.look === id) return;
    this.look = id;
    const L = LOOKS[id] || LOOKS.nova;
    this.base = L.big ? 1.04 : 1;
    const show = () => {
      if (this.look !== id) return;
      if (this.rig) this.root.remove(this.rig.obj);
      this.rig = this.rigs[id];
      this.root.add(this.rig.obj);
    };
    if (this.rigs[id]) { show(); return; }
    model('survivor_' + id).then(g => { if (!this.rigs[id]) this.rigs[id] = new Rig(g); show(); }).catch(e => console.warn(e));
  }
  // Équipement visible selon les armes possédées
  setKit(up) {
    const fl = !!up.flame, sg = !!up.shotgun, rk = !!up.rocket;
    const held = fl ? 'flamer' : sg ? 'shotgun' : 'pistol';
    const key = held + (rk ? 'r' : '') + (fl ? 't' : '') + (this.wep.pistol ? 'w' : '');
    if (this.kit === key) return;
    this.kit = key;
    this.held = held;
    this.long = held !== 'pistol';
    this.backRocket = rk; this.backTanks = fl;
  }
  setColorRing(col) { if (col) { this.ring.material.color.set(col); this.ring.visible = true; } else this.ring.visible = false; }
  hide() {
    this.root.visible = false; this.aura.visible = false; this.flash.visible = false; this.flashL.visible = false;
    for (const k in this.wep) this.wep[k].visible = false;
  }
  /**
   * Animation en partie.
   * @param p joueur (sim ou réseau) : x, y, aim, moving, dashT, down, recoil, muzzle, flameOn, inv, overT, hurtT, lmx, lmy
   */
  update(p, ts, dt) {
    const S = this.st, root = this.root;
    root.visible = !(p.inv > 0 && !p.down && Math.floor(ts * 20) % 2 === 0 && p.inv < 2.4);
    root.position.set(p.x, 0, p.y);
    root.scale.setScalar(this.base);
    // Locomotion : les jambes suivent la direction de course (donnée par la simulation, sans bruit),
    // le buste se tourne vers la visée ; au-delà de ~110° on court à reculons. Tout est lissé.
    const moving = !!p.moving && !p.down;
    S.run += ((moving ? 1 : 0) - S.run) * (1 - Math.exp(-dt * 9));
    // vitesse réelle (positions successives), lissée ; les téléportations sont écrêtées
    if (S.px !== undefined && dt > 0) {
      const v = moving ? Math.min(Math.hypot(p.x - S.px, p.y - S.py) / dt, 700) : 0;
      S.spd += (v - S.spd) * (1 - Math.exp(-dt * 10));
    }
    S.px = p.x; S.py = p.y;
    // roulade : démarre avec l'esquive, dure un peu plus longtemps que le déplacement
    if (p.dashT > 0 && !S.dashed) { S.dashed = true; S.dodge = 0.42; S.dodgeA = Math.atan2(p.dvy || p.lmy || 0, p.dvx || p.lmx || 1); }
    if (p.dashT <= 0) S.dashed = false;
    S.dodge = Math.max(0, S.dodge - dt);
    const dk = S.dodge > 0 ? Math.min(1, S.dodge / 0.08, (0.42 - S.dodge) / 0.04 + 0.2) : 0;
    const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const moveA = Math.atan2(p.lmy || 0, p.lmx || 1);
    let legsTarget = p.aim;
    if (moving) {
      const diff = Math.abs(wrap(p.aim - moveA));
      if (!S.back && diff > 2.0) S.back = true;
      else if (S.back && diff < 1.55) S.back = false;
      legsTarget = S.back ? moveA + Math.PI : moveA;
    } else S.back = false;
    if (S.legsA === undefined) S.legsA = legsTarget;
    S.legsA += wrap(legsTarget - S.legsA) * (1 - Math.exp(-dt * 11));
    const turn = wrap(S.legsA - (S.prevLegs === undefined ? S.legsA : S.prevLegs)) / Math.max(dt, 1e-3);
    S.prevLegs = S.legsA;
    let legsA = S.legsA;
    if (S.dodge > 0) legsA = S.dodgeA;
    // le corps penche vers l'intérieur des virages en courant
    const leanT = Math.max(-0.13, Math.min(0.13, turn * 0.035 * S.run * Math.min(1, S.spd / 150)));
    S.lean += (leanT - S.lean) * (1 - Math.exp(-dt * 8));
    root.rotation.set(0, Math.PI / 2 - legsA, S.dodge > 0 ? 0 : S.lean);
    // rotation du buste vers la visée (repère trois.js : lacet = -angle de jeu)
    const twistT = S.dodge > 0 ? 0 : Math.max(-1.9, Math.min(1.9, wrap(legsA - p.aim)));
    S.yawOff += (twistT - S.yawOff) * (1 - Math.exp(-dt * 16));
    const R = this.rig;
    this.placeWeapons(p, false);
    if (!R) return;
    // à terre / relevé : fondu (la chute et le relevé ne sautent pas d'une pose à l'autre)
    S.dn = (S.dn || 0) + ((p.down ? 1 : 0) - (S.dn || 0)) * (1 - Math.exp(-dt * 7));
    const dn = S.dn < 0.002 ? 0 : S.dn > 0.998 ? 1 : S.dn, d = dk * (1 - dn);
    const up = this.long ? 'rifleUp' : 'pistolUp';
    // marche → course selon la vitesse (m/s dans le repère du modèle), phase commune avancée par la distance
    const ms = S.spd / (SCALE * this.base), kRun = sstep(1.1, 2.0, ms), loco = S.run * (1 - d) * (1 - dn);
    const w = { idleLo: (1 - S.run) * (1 - d) * (1 - dn), walkLo: loco * (1 - kRun), runLo: loco * kRun, dodge: d, down: dn };
    w[up] = (1 - d) * (1 - dn);
    R.weights(w);
    const cyc = R.walkM + (R.runM - R.walkM) * kRun;
    S.ph = (S.ph + (S.back ? -1 : 1) * dt * ms / cyc + 1) % 1;
    R.a.runLo.time = S.ph * R.a.runLo.getClip().duration;
    R.a.walkLo.time = S.ph * R.a.walkLo.getClip().duration;
    if (S.dodge > 0) R.a.dodge.time = (1 - S.dodge / 0.42) * R.a.dodge.getClip().duration;
    R.mixer.update(dt);
    const b = R.bone;
    // buste vers la visée : la rotation est répartie sur la colonne, la poitrine et le cou
    if (b.spine && Math.abs(S.yawOff) > 0.001 && !p.down && d < 0.5) {
      this.root.updateMatrixWorld(true);
      this.twist(b.spine, S.yawOff * 0.4);
      this.twist(b.chest, S.yawOff * 0.4);
      if (b.neck) this.twist(b.neck, S.yawOff * 0.2);
    }
    // recul de l'arme : léger mouvement du buste
    if (b.chest && p.recoil > 0) { Q1.setFromAxisAngle(V1.set(1, 0, 0), -p.recoil * 0.05); b.chest.quaternion.multiply(Q1); }
    // coup reçu : le buste et la tête encaissent vers l'arrière
    if (b.chest && p.hurtT > 0 && !p.down) {
      const u = 1 - Math.min(1, p.hurtT / 0.25), k = u < 0.15 ? sstep(0, 0.15, u) : 1 - sstep(0.15, 1, u);
      Q1.setFromAxisAngle(V1.set(1, 0, 0), -0.22 * k); b.chest.quaternion.multiply(Q1);
      if (b.head) { Q1.setFromAxisAngle(V1.set(1, 0, 0), -0.18 * k); b.head.quaternion.multiply(Q1); }
    }
    // coupe du bois : le buste frappe en rythme (la hache est posée par le rendu de la base)
    if (p.chopping === 1 && b.chest && b.spine) {
      const k = Math.sin(performance.now() / 1000 * 15);
      Q1.setFromAxisAngle(V1.set(1, 0, 0), 0.25 + k * 0.3); b.spine.quaternion.multiply(Q1);
      Q1.setFromAxisAngle(V1.set(1, 0, 0), 0.15 + k * 0.2); b.chest.quaternion.multiply(Q1);
    }
    this.root.updateMatrixWorld(true);
    this.placeWeapons(p, true);
    // effets
    const fl = this.flash, show = p.muzzle > 0 && !p.down && this.held !== 'flamer' && this.wVis;
    fl.visible = this.flashL.visible = show;
    if (show) {
      fl.position.copy(this.muzzleW); fl.scale.setScalar(0.6 + Math.random() * 0.6);
      this.flashL.position.copy(this.muzzleW); this.flashL.rotation.set(-Math.PI / 2, 0, -p.aim + Math.random() * 0.4 - 0.2);
      this.flashL.scale.setScalar(this.held === 'shotgun' ? 1.5 : 1);
    }
    this.aura.visible = p.overT > 0 && !p.down;
    this.aura.position.set(p.x, 0.8, p.y);
    this.aura.material.opacity = 0.45 + 0.25 * Math.sin(ts * 12);
    const hurt = p.hurtT > 0 ? p.hurtT : 0;
    if (hurt || this._em) { for (const m of R.mats) m.emissive.setRGB(hurt * 1.6, hurt * 0.08, hurt * 0.06); }
    this._em = hurt > 0;
  }
  // Rotation autour de la verticale du monde, appliquée à un os (dans le repère de son parent)
  twist(bone, a) {
    if (!bone) return;
    bone.parent.getWorldQuaternion(Q1);
    Q2.setFromAxisAngle(UP, a);
    Q2.premultiply(Q1.clone().invert()).multiply(Q1);
    bone.quaternion.premultiply(Q2);
    bone.updateMatrixWorld(true);
  }
  // Centre de la prise d'une main : la poignée passe au centre du cercle des articulations du majeur fléchi
  // (repli : paume, dans l'axe de l'avant-bras)
  gripPoint(side, out) {
    const b = this.rig.bone, h = b['hand' + side], m1 = b['f_middle1' + side], m2 = b['f_middle2' + side], m3 = b['f_middle3' + side];
    h.getWorldPosition(out);
    if (m1 && m2 && m3) {
      const c = circumcenter(m1.getWorldPosition(J1), m2.getWorldPosition(J2), m3.getWorldPosition(J3), J4);
      if (c && c.distanceTo(out) < 0.15 * SCALE * this.base) return out.copy(c);
    }
    b['forearm' + side].getWorldPosition(J1);
    return out.addScaledVector(J1.subVectors(out, J1).normalize(), 0.055 * SCALE * this.base);
  }
  // Arme dans les mains, orientée par la main droite (haut de l'arme = ligne des jointures auriculaire → index).
  // Pistolet : canon dans l'axe de la main. Arme longue : de la prise droite vers la prise gauche.
  placeWeapons(p, ready) {
    const R = this.rig, W = this.wep;
    const active = this.held;
    this.wVis = false;
    for (const k in W) W[k].visible = false;
    if (!R || !ready || !W[active] || (p && (p.down || p.chopping === 1))) return;
    const b = R.bone, hR = b.handR, hL = b.handL, fR = b.forearmR;
    if (!hR || !hL || !fR) return;
    const wo = W[active];
    const grip = this.gripPoint('R', GR), wrist = hR.getWorldPosition(WR), up = WUP, fwd = WFW;
    if (b.f_index1R && b.f_pinky1R) up.subVectors(b.f_index1R.getWorldPosition(V1), b.f_pinky1R.getWorldPosition(V2)).normalize();
    else up.copy(UP);
    if (active === 'pistol') {
      if (b.f_middle1R) fwd.subVectors(b.f_middle1R.getWorldPosition(V1), wrist); else fwd.subVectors(wrist, fR.getWorldPosition(V1));
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    } else {
      fwd.subVectors(this.gripPoint('L', V2), grip).normalize();
      up.addScaledVector(fwd, -up.dot(fwd)).normalize();
    }
    wo.position.copy(grip);
    wo.up.copy(up);
    wo.scale.setScalar(SCALE * this.base);
    wo.lookAt(V1.copy(grip).add(fwd));
    wo.visible = this.root.visible;
    this.wVis = wo.visible;
    wo.updateMatrixWorld();
    this.muzzleW.set(0, 0.045, MUZZLE[active] || 0.2).applyMatrix4(wo.matrixWorld);
    // équipement dans le dos
    const ch = b.chest;
    if (ch && (this.backRocket || this.backTanks)) {
      ch.getWorldPosition(V2);
      const fwd = V3.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y));
      if (this.backTanks && W.tanks) {
        const t = W.tanks;
        t.position.copy(V2).addScaledVector(fwd, -0.19 * SCALE).add(V1.set(0, 0.02 * SCALE, 0));
        t.rotation.set(0, this.root.rotation.y, 0); t.scale.setScalar(SCALE * this.base); t.visible = this.root.visible;
      }
      if (this.backRocket && W.rocket && !this.backTanks) {
        const t = W.rocket;
        t.position.copy(V2).addScaledVector(fwd, -0.2 * SCALE).add(V1.set(0, 0.05 * SCALE, 0));
        t.rotation.set(0.9, this.root.rotation.y, 0, 'YXZ'); t.scale.setScalar(SCALE * this.base); t.visible = this.root.visible;
      }
    }
  }
  // Pose de vitrine (menu) : attente détendue, arme baissée
  showcase(ts, spin, dt = 0.016) {
    const root = this.root;
    root.visible = true;
    root.scale.setScalar(this.base);
    this.aura.visible = false; this.ring.visible = false; this.flash.visible = false; this.flashL.visible = false;
    root.rotation.set(0, -0.35 + Math.sin(ts * 0.3) * 0.08 + (1 - Math.cos(spin * Math.PI)) * Math.PI, 0);
    const R = this.rig;
    if (!R) { this.placeWeapons(null, false); return; }
    R.weights(this.long ? { menuR: 1 } : { menuP: 1 });
    R.mixer.update(dt);
    root.updateMatrixWorld(true);
    this.placeWeapons(null, true);
  }
}
