// Survivant 3D articulé : hanches, genoux, épaules, coudes, tête ; animations de course, visée, recul,
// roulade, chute ; arme tenue selon l'équipement (pistolet, fusil à pompe, lance-flammes, lance-roquettes).
import * as THREE from 'three';
import { LOOKS } from '../../../shared/data.js';

const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.8 }, o || {}));
const sph = (r, w = 16, h = 12, ...a) => new THREE.SphereGeometry(r, w, h, ...a);
const cap = (r, l, rs = 10) => new THREE.CapsuleGeometry(r, l, 4, rs);
const cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
// Boîte aux arêtes arrondies (chaussures, armes)
function rbox(w, h, d, r = 1) {
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3), p = g.attributes.position, v = new THREE.Vector3();
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const c = new THREE.Vector3(Math.max(-hw, Math.min(hw, v.x)), Math.max(-hh, Math.min(hh, v.y)), Math.max(-hd, Math.min(hd, v.z)));
    const n = v.clone().sub(c);
    if (n.lengthSq() > 0) { n.normalize().multiplyScalar(r); v.copy(c).add(n); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export class Survivor {
  constructor(scene) {
    this.scene = scene;
    const M = this.m = {
      shirt: std(0x3f8efc), skin: std(0xffcc99, { roughness: 0.65 }), pants: std(0x2f3d5c), hair: std(0x5d4037, { roughness: 0.9 }),
      hat: std(0xe53935), shoe: std(0x333333, { roughness: 0.6 }), sole: std(0xf2f2f2), pack: std(0x7a5a43),
      gun: std(0x2f343b, { roughness: 0.35, metalness: 0.7 }), wood: std(0x8d5a2b, { roughness: 0.6 }),
      tank: std(0xe53935, { roughness: 0.3, metalness: 0.45 }), tube: std(0x5b6b3a, { roughness: 0.5, metalness: 0.3 }),
      steel: std(0xb0bec5, { roughness: 0.3, metalness: 0.8 }), white: std(0xffffff, { roughness: 0.4 }), dark: std(0x1f2233, { roughness: 0.5 }),
      lens: std(0x4dd0e1, { emissive: 0x0b6b78, roughness: 0.15, metalness: 0.2 }), belt: std(0x4e342e), cheek: std(0xff8a80, { roughness: 0.9 }),
    };
    this.allMats = Object.values(M);
    const root = this.root = new THREE.Group();
    const body = this.body = new THREE.Group(); body.position.y = 18; root.add(body);
    const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
    };
    const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    // Bassin et jambes (genoux articulés)
    const hips = this.hips = grp(body, 0, -3, 0);
    add(hips, cap(5.6, 2.4), M.pants, 0, 0, 0, 0, 0, Math.PI / 2).scale.set(1, 1.1, 0.8);
    this.legs = [-1, 1].map(s => {
      const thigh = grp(hips, 3.4 * s, -0.5, 0);
      add(thigh, cap(2.9, 4.2), M.pants, 0, -4.2, 0);
      const knee = grp(thigh, 0, -8.6, 0);
      add(knee, cap(2.5, 3.6), M.pants, 0, -3.6, 0);
      const foot = grp(knee, 0, -7.4, 0);
      add(foot, rbox(4.8, 3, 8.4, 1.3), M.shoe, 0, -0.6, 1.4);
      add(foot, rbox(5, 0.9, 8.8, 0.4), M.sole, 0, -2.1, 1.4);
      return { thigh, knee, foot };
    });
    // Torse, ceinture, col
    const spine = this.spine = grp(body, 0, -1, 0);
    this.torso = add(spine, cap(6.2, 6.4, 12), M.shirt, 0, 8, 0);
    this.torso.scale.set(1.18, 1, 0.82);
    add(spine, cyl(6.9, 7.1, 2, 16), M.belt, 0, 2.2, 0).scale.set(1.12, 1, 0.84);
    add(spine, box(2.4, 1.8, 0.8), M.steel, 0, 2.2, 5.9);
    add(spine, new THREE.TorusGeometry(3.4, 1, 6, 14), M.shirt, 0, 15.4, 0.3, Math.PI / 2);
    // Équipement dans le dos
    this.pack = add(spine, rbox(10.5, 12, 5.8, 1.6), M.pack, 0, 8.6, -6.6);
    this.packFlap = add(spine, rbox(10.8, 4, 6.2, 1.2), std(0x5d4330), 0, 13, -6.6);
    this.tanks = [-1, 1].map(s => add(spine, cap(3.2, 9), M.tank, 3.6 * s, 9, -7.4));
    this.tankCap = add(spine, cyl(1.4, 1.4, 2.5, 8), M.steel, 3.6, 17.2, -7.4);
    this.tube = add(spine, cyl(3.2, 3.2, 26, 14), M.tube, 8.8, 18.8, -1.5, Math.PI / 2);
    this.tubeRing = add(spine, cyl(3.6, 3.6, 2, 14), M.dark, 8.8, 18.8, 10.5, Math.PI / 2);
    this.coil = add(spine, new THREE.TorusGeometry(2.4, 0.8, 6, 12), std(0xb87333, { metalness: 0.7, roughness: 0.3, emissive: 0x2a1000 }), 0, 16.5, -7.2, Math.PI / 2);
    // Tête : visage, cheveux, accessoires
    const neck = this.neck = grp(spine, 0, 15.5, 0.4);
    add(neck, cyl(2.4, 2.6, 3, 10), M.skin, 0, 0.8, 0);
    const head = this.head = grp(neck, 0, 7.6, 0.4);
    add(head, sph(6.6, 20, 16), M.skin, 0, 0, 0).scale.set(1, 1.02, 0.98);
    for (const s of [-1, 1]) {
      add(head, sph(1.5, 10, 8), M.skin, 6.4 * s, -0.4, -0.4).scale.set(0.6, 1, 0.9);
      add(head, sph(1.35, 12, 10), M.white, 2.4 * s, 0.6, 5.9).scale.set(0.9, 1.15, 0.6);
      add(head, sph(0.75, 10, 8), M.dark, 2.4 * s, 0.5, 6.55);
      add(head, sph(0.25, 6, 4), M.white, 2.6 * s, 0.85, 7.05);
      this.brow = add(head, rbox(2.6, 0.7, 0.8, 0.3), M.hair, 2.4 * s, 2.5, 6.0, 0, 0, -0.12 * s);
      add(head, sph(1.1, 8, 6), M.cheek, 4.1 * s, -1.6, 4.9).scale.set(1, 0.6, 0.4);
    }
    add(head, sph(1.1, 10, 8), M.skin, 0, -0.8, 6.8).scale.set(0.9, 0.8, 0.8);
    this.mouth = add(head, new THREE.TorusGeometry(1.4, 0.35, 6, 12, Math.PI), M.dark, 0, -2.6, 6.1, Math.PI, 0, 0);
    // Coiffures (une seule visible selon le personnage)
    this.hair = {
      short: add(head, sph(7, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, 0, 0.6, -0.6, -0.3),
      pony: add(head, sph(7.1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, 0, 0.6, -0.5, -0.32),
      spiky: new THREE.Group(),
    };
    this.ponyTail = add(head, cap(2.4, 5), M.hair, 0, -1.8, -7.8, -0.5);
    this.ponyBand = add(head, cyl(1.9, 1.9, 1.2, 10), M.hat, 0, 1.4, -7.2, -0.5);
    head.add(this.hair.spiky);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      add(this.hair.spiky, new THREE.ConeGeometry(2.2, 6, 6), M.hair, Math.cos(a) * 3.6, 5.6, Math.sin(a) * 3.6 - 1, Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
    }
    add(this.hair.spiky, sph(6.9, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), M.hair, 0, 0.8, -0.6, -0.3);
    this.cap = new THREE.Group(); head.add(this.cap);
    add(this.cap, sph(7.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.hat, 0, 1, 0);
    add(this.cap, new THREE.CylinderGeometry(6.6, 6.6, 0.9, 20, 1, false, -Math.PI * 0.45, Math.PI * 0.9), M.hat, 0, 1.4, 3.2).scale.set(1, 1, 1.25);
    add(this.cap, sph(0.9, 8, 6), M.white, 0, 8.1, 0);
    this.helmet = new THREE.Group(); head.add(this.helmet);
    add(this.helmet, sph(7.8, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.hat, 0, 1.2, 0).scale.set(1, 0.95, 1.05);
    add(this.helmet, new THREE.TorusGeometry(7.7, 0.8, 6, 24), M.hat, 0, 1.3, 0, Math.PI / 2).scale.set(1, 1.05, 1);
    add(this.helmet, rbox(3, 1.4, 1.6, 0.5), M.dark, 0, 3, 7.3);
    this.goggles = new THREE.Group(); head.add(this.goggles);
    for (const s of [-1, 1]) add(this.goggles, cyl(2, 2, 1.6, 14), M.lens, 2.6 * s, 1.6, 6.3, Math.PI / 2);
    add(this.goggles, new THREE.TorusGeometry(6.9, 0.6, 6, 24), M.dark, 0, 1.6, 0, Math.PI / 2);
    this.beard = add(head, sph(5.6, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.hair, 0, -0.8, 2.2);
    this.beard.scale.set(1.05, 1.15, 1);
    // Bras (épaule → coude → main)
    this.arms = [-1, 1].map(s => {
      const sh = grp(spine, 8.4 * s, 13, 0.6);
      add(sh, sph(3, 12, 10), M.shirt, 0, 0, 0);
      add(sh, cap(2.4, 4), M.shirt, 0, -3.6, 0);
      const el = grp(sh, 0, -7.4, 0);
      add(el, cap(2.1, 4), M.skin, 0, -3.4, 0);
      const hand = grp(el, 0, -7.4, 0);
      add(hand, sph(2.5, 12, 10), M.skin, 0, 0, 0).scale.set(1, 1, 1.15);
      return { sh, el, hand };
    });
    // Armes (une seule visible, tenue dans la main droite)
    const gun = this.gun = grp(this.arms[1].hand, 0, -0.5, 0);
    this.weapons = {};
    const w = this.weapons;
    w.blaster = grp(gun);
    add(w.blaster, rbox(3.4, 4.2, 12, 1), M.gun, 0, 1.6, 4.5);
    add(w.blaster, rbox(3, 5.5, 3, 0.8), M.dark, 0, -1.6, 0.4, 0.25);
    add(w.blaster, cyl(1.1, 1.1, 3, 8), M.steel, 0, 2.2, 11.2, Math.PI / 2);
    w.shotgun = grp(gun);
    add(w.shotgun, cyl(1.4, 1.4, 22, 10), M.gun, 0, 2.4, 9, Math.PI / 2);
    add(w.shotgun, cyl(1.2, 1.2, 18, 10), M.gun, 0, 0.2, 8, Math.PI / 2);
    add(w.shotgun, rbox(3.2, 2.8, 8, 1), M.wood, 0, 0.4, 12);
    add(w.shotgun, rbox(3.4, 5, 7, 1), M.gun, 0, 1.2, 0.5);
    add(w.shotgun, rbox(3, 5.5, 10, 1.2), M.wood, 0, -0.6, -6, -0.25);
    w.flame = grp(gun);
    add(w.flame, rbox(3.8, 4.6, 14, 1.2), M.tank, 0, 1.4, 4);
    add(w.flame, cyl(1.6, 2.6, 7, 12), M.steel, 0, 1.6, 13.5, Math.PI / 2);
    add(w.flame, rbox(3, 5, 3, 0.8), M.dark, 0, -1.8, 1, 0.2);
    this.pilot = add(w.flame, sph(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0x66ccff }), 0, -0.4, 17);
    this.flash = new THREE.Mesh(sph(4.5, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    gun.add(this.flash);
    // Aura de rage au sol
    this.aura = new THREE.Mesh(new THREE.RingGeometry(22, 29, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.aura.visible = false;
    // Anneau de couleur du joueur (multijoueur)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(15, 19, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    this.ring.position.y = 0.7; this.ring.visible = false;
    root.add(this.ring);
    scene.add(root, this.aura);
    this.look = null; this.kit = null; this.base = 1;
    this.anim = { run: 0, t: 0, hitT: 0 };
    root.visible = false;
  }
  setLook(id) {
    if (this.look === id) return;
    this.look = id;
    const L = LOOKS[id] || LOOKS.nova, M = this.m;
    M.shirt.color.set(L.shirt); M.skin.color.set(L.skin); M.hair.color.set(L.hair); M.pants.color.set(L.pants); M.shoe.color.set(L.shoes || '#333');
    if (L.hatColor) M.hat.color.set(L.hatColor);
    M.cheek.color.set(L.skin).lerp(new THREE.Color('#ff8a80'), 0.45);
    const style = L.hat ? 'none' : (L.hairStyle || 'short');
    this.hair.short.visible = style === 'short';
    this.hair.pony.visible = style === 'pony';
    this.hair.spiky.visible = style === 'spiky';
    this.ponyTail.visible = this.ponyBand.visible = style === 'pony';
    this.cap.visible = L.hat === 'cap';
    this.helmet.visible = L.hat === 'helmet';
    this.goggles.visible = !!L.goggles;
    this.beard.visible = !!L.beard;
    this.base = L.big ? 1.14 : 1;
    this.root.scale.setScalar(this.base);
  }
  // Équipement visible selon les armes possédées
  setKit(up) {
    const fl = !!up.flame, sg = !!up.shotgun, rk = !!up.rocket, bo = !!up.bolt;
    const held = fl ? 'flame' : sg ? 'shotgun' : 'blaster';
    const key = held + (rk ? 'r' : '') + (bo ? 'b' : '');
    if (this.kit === key) return;
    this.kit = key;
    for (const k in this.weapons) this.weapons[k].visible = k === held;
    for (const t of this.tanks) t.visible = fl;
    this.tankCap.visible = fl;
    this.pack.visible = this.packFlap.visible = !fl;
    this.tube.visible = this.tubeRing.visible = rk;
    this.coil.visible = bo && !fl;
    this.flash.position.set(0, held === 'shotgun' ? 2.4 : 1.8, held === 'shotgun' ? 21 : held === 'flame' ? 18 : 13.5);
    this.held = held;
  }
  setColorRing(col) { if (col) { this.ring.material.color.set(col); this.ring.visible = true; } else this.ring.visible = false; }
  hide() { this.root.visible = false; this.aura.visible = false; }
  /**
   * Pose et animation.
   * @param p   joueur (sim ou réseau) : x, y, aim, moving, dashT, down, recoil, muzzle, flameOn, inv, overT
   */
  update(p, ts, dt) {
    const A = this.anim, root = this.root;
    root.visible = !(p.inv > 0 && !p.down && Math.floor(ts * 20) % 2 === 0 && p.inv < 2.4);
    root.position.set(p.x, 0, p.y);
    A.run += ((p.moving && !p.down ? 1 : 0) - A.run) * Math.min(1, dt * 10);
    A.t += dt * (8 + 6 * A.run);
    const run = A.run, ph = A.t, sw = Math.sin(ph);
    root.rotation.set(0, Math.PI / 2 - p.aim, 0);
    // Jambes : cuisse + genou plié quand la jambe revient
    this.legs.forEach((L, i) => {
      const s = i ? -sw : sw;
      L.thigh.rotation.x = -s * 0.75 * run;
      L.knee.rotation.x = Math.max(0, Math.sin(ph + (i ? Math.PI : 0) + 1.2)) * 1.1 * run;
      L.foot.rotation.x = -L.knee.rotation.x * 0.3;
    });
    const breath = Math.sin(ts * 2.4) * (1 - run);
    this.body.position.y = 18 + Math.abs(sw) * 1.4 * run + breath * 0.15;
    this.spine.rotation.x = 0.1 * run - p.recoil * 0.06;
    this.spine.rotation.y = Math.sin(ph) * 0.08 * run;
    this.torso.scale.y = 1 + breath * 0.012;
    // Bras : droit tient l'arme vers l'avant, gauche soutient (ou balance en courant pour le pistolet)
    const R = this.arms[1], Lf = this.arms[0];
    const twoHands = this.held !== 'blaster';
    R.sh.rotation.set(-1.45 + p.recoil * 0.25, 0.12, 0);
    R.el.rotation.set(-0.15 - p.recoil * 0.35, 0, 0);
    if (twoHands) { Lf.sh.rotation.set(-1.2, -0.55, 0); Lf.el.rotation.set(-0.7, 0, 0); }
    else { Lf.sh.rotation.set(sw * 0.7 * run - 0.1, 0, 0.1); Lf.el.rotation.set(-0.3 - 0.4 * run, 0, 0); }
    R.hand.rotation.set(1.45, 0, 0);
    this.head.rotation.set(0.05 - 0.06 * run, 0, Math.sin(ts * 0.8) * 0.03);
    this.mouth.scale.y = p.flameOn > 0 || p.muzzle > 0 ? 1.6 : 1;
    // Roulade : tour complet autour de l'axe latéral, en boule
    if (p.dashT > 0) {
      const k = 1 - p.dashT / 0.16;
      this.body.rotation.set(k * Math.PI * 2, 0, 0);
      for (const L of this.legs) { L.thigh.rotation.x = -1.3; L.knee.rotation.x = 1.8; }
    } else this.body.rotation.set(0, 0, 0);
    // À terre (coop) : allongé sur le dos
    if (p.down) {
      this.body.rotation.set(-Math.PI / 2, 0, 0.2);
      this.body.position.y = 6;
      R.sh.rotation.set(-2.6, 0, 0.4); Lf.sh.rotation.set(-2.5, 0, -0.4);
    }
    this.flash.visible = p.muzzle > 0 && !p.down && this.held !== 'flame';
    this.flash.scale.setScalar(0.7 + Math.random() * 0.7);
    if (this.pilot) this.pilot.scale.setScalar(p.flameOn > 0 ? 1.6 + Math.random() : 1);
    // Rage
    this.aura.visible = p.overT > 0 && !p.down;
    this.aura.position.set(p.x, 0.8, p.y);
    this.aura.material.opacity = 0.45 + 0.25 * Math.sin(ts * 12);
    // Coup reçu : bref éclat rouge
    if (p.hurtT > 0) { for (const m of [this.m.skin, this.m.shirt]) m.emissive.setRGB(p.hurtT * 2, 0.05, 0.05); }
    else if (this._em) { for (const m of [this.m.skin, this.m.shirt]) m.emissive.setRGB(0, 0, 0); }
    this._em = p.hurtT > 0;
  }
  // Pose de vitrine (menu) : respiration, regard, petite rotation
  showcase(ts, spin) {
    const root = this.root;
    root.visible = true;
    for (const L of this.legs) { L.thigh.rotation.x = 0; L.knee.rotation.x = 0; L.foot.rotation.x = 0; }
    this.legs[0].thigh.rotation.z = 0.06; this.legs[1].thigh.rotation.z = -0.06;
    const br = Math.sin(ts * 2.4);
    this.body.rotation.set(0, 0, 0);
    this.body.position.y = 18 + br * 0.2;
    this.spine.rotation.set(0.02 * br, Math.sin(ts * 0.6) * 0.1, 0);
    const R = this.arms[1], L = this.arms[0];
    R.sh.rotation.set(-0.9, 0.3, 0.1); R.el.rotation.set(-0.9, 0, 0); R.hand.rotation.set(1.6, 0.3, 0);
    if (this.held !== 'blaster') { L.sh.rotation.set(-0.7, -0.5, 0); L.el.rotation.set(-1.2, 0, 0); }
    else { L.sh.rotation.set(0.05, 0, 0.18); L.el.rotation.set(-0.25, 0, 0); }
    this.head.rotation.set(-0.08 + Math.sin(ts * 0.9) * 0.05, Math.sin(ts * 0.45) * 0.35, 0);
    this.flash.visible = false; this.aura.visible = false; this.ring.visible = false;
    root.rotation.set(0, -0.6 + Math.sin(ts * 0.5) * 0.15 + (1 - Math.cos(spin * Math.PI)) * Math.PI, 0);
  }
}
