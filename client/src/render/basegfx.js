// Rendu du mode Défense de base : drapeau (tissu animé), barricades, murs renforcés, pieux, tourelles,
// aperçu de construction (vert / rouge) et hache pour couper du bois.
import * as THREE from 'three';
import { BUILD } from '../../../shared/base.js';
// Matériaux peints partagés avec les décors (props.js) : même palette et mêmes coups de pinceau
function makeMats(props) {
  // géométries en unités du jeu, sans couleurs de sommet
  const P = (k, c, o = {}) => props.painted(k, c, Object.assign({ os: 1 / 28.5, noVC: true }, o));
  return {
    wood: P('wood', 0xb08050), woodD: P('wood', 0x7a5438), bark: P('bark', 0xffffff),
    metal: P('paint', 0x6a7040, { std: { roughness: 0.5, metalness: 0.3 } }), steel: P('paint', 0x3a3d42, { std: { roughness: 0.4, metalness: 0.6 } }),
    sand: P('soil', 0xb8a070), stone: P('rock', 0xffffff), pole: P('paint', 0xb8bcc2, { std: { roughness: 0.35, metalness: 0.7 } }),
    rope: P('paint', 0x8a7650, { std: { roughness: 0.9 } }),
  };
}

// Modèles (unités du jeu : ~28,5 par mètre)
function buildModels(M) {
  const box = (w, h, d, m, x, y, z, ry = 0, rz = 0, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; return o; };
  const cyl = (r1, r2, h, m, x, y, z, rx = 0, rz = 0, seg = 10) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = o.receiveShadow = true; return o; };
  const T = {};
  // Barricade : deux poteaux, planches clouées de travers
  let g = new THREE.Group();
  for (const x of [-30, 30]) g.add(cyl(3.2, 3.6, 34, M.bark, x, 17, 0));
  [[8, 0.04], [17, -0.05], [26, 0.07]].forEach(([y, r], i) => g.add(box(76, 7.5, 3.5, i % 2 ? M.woodD : M.wood, 0, y, 2.5 * (i % 2 ? -1 : 1), 0, r)));
  g.add(box(80, 6, 3, M.wood, 0, 16, -3.5, 0, 0.38));
  T.wall = g;
  // Mur renforcé : palissade, tôles et sacs de sable
  g = new THREE.Group();
  for (let i = 0; i < 7; i++) { const x = -31 + i * 10.3; g.add(cyl(4.6, 4.8, 40 + (i % 3) * 3, M.bark, x, 20, 0)); const tip = new THREE.Mesh(new THREE.ConeGeometry(4.6, 6, 8), M.bark); tip.position.set(x, 43 + (i % 3) * 3, 0); g.add(tip); }
  g.add(box(74, 18, 2, M.metal, 0, 18, -6.5));
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(7, 10, 6), M.sand); s.scale.set(1.5, 0.7, 1); s.position.set(-30 + i * 12, 4, 9); s.castShadow = true; g.add(s); }
  for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(7, 10, 6), M.sand); s.scale.set(1.5, 0.7, 1); s.position.set(-24 + i * 12, 12, 9); s.castShadow = true; g.add(s); }
  T.wall2 = g;
  // Pieux : piquets taillés en pointe, inclinés vers l'extérieur
  g = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2, r = i % 2 ? 14 : 6;
    const st = new THREE.Group();
    st.add(cyl(2.2, 2.4, 26, M.bark, 0, 13, 0)); const tip = new THREE.Mesh(new THREE.ConeGeometry(2.2, 8, 7), M.wood); tip.position.y = 30; st.add(tip);
    st.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); st.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    st.traverse(o => { if (o.isMesh) o.castShadow = true; });
    g.add(st);
  }
  T.spikes = g;
  // Tourelle : trépied, caisse de munitions, tête orientable avec canon
  g = new THREE.Group();
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; g.add(cyl(1.6, 1.6, 30, M.steel, Math.cos(a) * 9, 13, Math.sin(a) * 9, Math.sin(a) * 0.45, -Math.cos(a) * 0.45, 6)); }
  g.add(box(16, 9, 12, M.metal, 0, 4.5, 14));
  const head = new THREE.Group(); head.position.y = 28; head.name = 'head';
  head.add(box(18, 12, 14, M.metal, 0, 0, 0));
  head.add(cyl(2.2, 2.2, 30, M.steel, 0, 2, 20, Math.PI / 2));
  head.add(cyl(3.2, 3.2, 6, M.steel, 0, 2, 34, Math.PI / 2));
  head.add(box(12, 9, 8, M.metal, 0, 2, -10));
  g.add(head);
  T.turret = g;
  return T;
}

export class BaseGfx {
  constructor(core, props) {
    this.core = core;
    this.M = makeMats(props);
    this.T = buildModels(this.M);
    this.group = new THREE.Group();
    core.scene.add(this.group);
    this.live = new Map();
    // Drapeau
    const f = this.flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 150, 10), this.M.pole); pole.position.y = 75; pole.castShadow = true;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(3.4, 12, 8), new THREE.MeshStandardMaterial({ color: 0xd8b040, metalness: 1, roughness: 0.3 })); ball.position.y = 152;
    f.add(pole, ball);
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(6 + (i % 3), 0), this.M.stone);
      st.position.set(Math.cos(a) * 20, 3, Math.sin(a) * 20); st.rotation.set(i, i * 2, 0); st.scale.y = 0.7; st.castShadow = st.receiveShadow = true; f.add(st);
    }
    this.clothU = { uTime: { value: 0 } };
    const cloth = new THREE.PlaneGeometry(70, 42, 24, 12).translate(35, 0, 0);
    const cm = new THREE.MeshStandardMaterial({ map: this.flagTexture(), side: THREE.DoubleSide, roughness: 0.85 });
    cm.onBeforeCompile = sh => {
      sh.uniforms.uTime = this.clothU.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float k = position.x / 70.0;
          transformed.z += sin(position.x * 0.12 - uTime * 6.0) * 5.0 * k + sin(position.y * 0.2 + uTime * 3.0) * 1.5 * k;
          transformed.y -= k * k * 6.0;`);
    };
    const cl = new THREE.Mesh(cloth, cm); cl.position.set(2, 126, 0); cl.castShadow = true;
    f.add(cl);
    this.group.add(f);
    // Aperçu de construction
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x4cff7a, transparent: true, opacity: 0.45, depthWrite: false });
    this.ghost = null; this.ghostType = null;
    const rc = document.createElement('canvas'); rc.width = rc.height = 512;
    const g2 = rc.getContext('2d'); g2.strokeStyle = 'rgba(255,255,255,0.9)'; g2.lineWidth = 3; g2.setLineDash([14, 10]); g2.beginPath(); g2.arc(256, 256, 250, 0, Math.PI * 2); g2.stroke();
    this.range = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(rc), transparent: true, opacity: 0.5, depthWrite: false }));
    this.range.visible = false;
    this.group.add(this.range);
    // Hache (pour couper du bois)
    const axe = this.axe = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 24, 8), this.M.wood); handle.rotation.x = Math.PI / 2; handle.position.z = 10;
    const bladeG = new THREE.BoxGeometry(1.2, 8, 7); const blade = new THREE.Mesh(bladeG, this.M.steel); blade.position.set(0, 3, 21);
    axe.add(handle, blade);
    axe.traverse(o => { if (o.isMesh) o.castShadow = true; });
    axe.visible = false;
    core.scene.add(axe);
    // limite de la zone : rangée de piquets et fil barbelé
    const R = 1700, N = 140;
    const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.2, 2.6, 46, 6).translate(0, 23, 0), this.M.bark, N);
    const M4 = new THREE.Matrix4();
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; M4.makeRotationZ((i % 3 - 1) * 0.08); M4.setPosition(Math.cos(a) * R, 0, Math.sin(a) * R); post.setMatrixAt(i, M4); }
    post.castShadow = true;
    const wire = new THREE.Mesh(new THREE.TorusGeometry(R, 0.7, 4, 280).rotateX(Math.PI / 2), this.M.steel);
    const wire2 = wire.clone(); wire.position.y = 30; wire2.position.y = 16;
    this.group.add(post, wire, wire2);
    this.group.visible = false;
  }
  flagTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#9c1c1c'; g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#e8dcc0';
    g.beginPath(); g.arc(128, 80, 44, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9c1c1c';
    g.beginPath(); g.moveTo(128, 46); g.lineTo(156, 108); g.lineTo(100, 108); g.closePath(); g.fill();
    for (let i = 0; i < 2000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * 256, Math.random() * 160, 2, 2); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  hide() { this.group.visible = false; this.axe.visible = false; }
  /**
   * @param base  état de la simulation (drapeau, constructions)
   * @param build aperçu : { type, x, y, rot, ok } ou null
   */
  update(base, ts, build) {
    if (!base) { this.hide(); return; }
    this.group.visible = true;
    this.clothU.uTime.value = ts;
    this.flag.position.set(base.flag.x, 0, base.flag.y);
    const seen = new Set();
    for (const s of base.structs) {
      seen.add(s.id);
      let o = this.live.get(s.id);
      if (!o) {
        o = this.T[s.type].clone(true);
        // copie par structure (teinte de dégâts) ; clone() ne reprend pas le shader peint : on le recopie
        o.traverse(m => {
          if (!m.isMesh) return;
          const src = m.material, c = src.clone();
          c.onBeforeCompile = src.onBeforeCompile; c.customProgramCacheKey = src.customProgramCacheKey;
          c.userData.base = src.color.clone();
          m.material = c;
        });
        o.userData.mats = [];
        o.traverse(m => { if (m.isMesh) o.userData.mats.push(m.material); });
        o.userData.pop = 0;
        this.group.add(o);
        this.live.set(s.id, o);
      }
      o.position.set(s.x, 0, s.y);
      o.rotation.y = -s.rot;
      // apparition, secousse quand frappée, assombrie selon les dégâts
      o.userData.pop = Math.min(1, o.userData.pop + 0.08);
      const pop = o.userData.pop, sh = s.hitT > 0 ? (Math.random() - 0.5) * 3 : 0;
      o.scale.set(1, pop * (2 - pop), 1);
      o.position.x += sh;
      const k = 0.45 + 0.55 * (s.hp / s.maxHp);
      for (const m of o.userData.mats) { m.color.copy(m.userData.base).multiplyScalar(k); m.emissive.setRGB(s.hitT > 0 ? 0.25 : 0, 0.02, 0); }
      if (s.type === 'turret') { const h = o.getObjectByName('head'); if (h) h.rotation.y = Math.PI / 2 - s.aim + s.rot; }
    }
    for (const [id, o] of this.live) if (!seen.has(id)) { this.group.remove(o); this.live.delete(id); }
    // aperçu
    if (build && build.type) {
      if (this.ghostType !== build.type) {
        if (this.ghost) this.group.remove(this.ghost);
        this.ghost = this.T[build.type].clone(true);
        this.ghost.traverse(m => { if (m.isMesh) { m.material = this.ghostMat; m.castShadow = false; } });
        this.group.add(this.ghost);
        this.ghostType = build.type;
      }
      this.ghost.visible = true;
      this.ghost.position.set(build.x, 0.5, build.y);
      this.ghost.rotation.y = -build.rot;
      this.ghostMat.color.setHex(build.ok ? 0x4cff7a : 0xff4a4a);
      const R = build.type === 'turret' ? BUILD.turret.range : 0;
      this.range.visible = R > 0;
      if (R) { this.range.position.set(build.x, 1, build.y); this.range.scale.set(R * 2, 1, R * 2); }
    } else {
      if (this.ghost) this.ghost.visible = false;
      this.range.visible = false;
    }
  }
  // Hache dans la main droite pendant qu'on coupe : mouvement de frappe
  updateAxe(sv, p, ts) {
    const on = p && p.chopping === 1 && !p.down && sv && sv.rig;
    this.axe.visible = !!on;
    if (!on) return;
    const b = sv.rig.bone, h = b.handR;
    if (!h) return;
    h.getWorldPosition(this.axe.position);
    const sw = Math.sin(ts * 15);
    this.axe.rotation.set(-0.6 + sw * 0.9, Math.PI / 2 - p.aim, 0, 'YXZ');
    this.axe.scale.setScalar(1.15);
  }
}
