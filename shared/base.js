// Mode « Défense de base » : protéger le drapeau.
// Les survivants coupent du bois, construisent barricades, pieux et tourelles entre les vagues.
// Les hordes arrivent par vagues de plus en plus fortes : elles cassent ce qui leur barre la route et
// foncent sur le drapeau. Le drapeau détruit, la partie est perdue.
import { TAU } from './data.js';

export const BUILD = {
  wall:   { name: 'Barricade',    wood: 10, hp: 320, len: 72, th: 16, solid: true },
  wall2:  { name: 'Mur renforcé', wood: 28, hp: 950, len: 72, th: 22, solid: true },
  spikes: { name: 'Pieux',        wood: 14, hp: 170, r: 28, solid: false, dps: 34 },
  turret: { name: 'Tourelle',     wood: 45, hp: 300, r: 19, solid: true, range: 430, cd: 0.3, dmg: 13 },
};
export const BUILD_IDS = ['wall', 'wall2', 'spikes', 'turret'];
// Bois que donne chaque type de décor quand on le coupe
export const WOOD = { tree: 34, pine: 28, deadtree: 20, log: 16, stump: 10, crate: 8 };
export const BASE_ARENA = 1700;
const PREP_FIRST = 60, PREP = 35;

export class Base {
  constructor(w) {
    this.w = w;
    this.flag = { x: 0, y: 0, r: 24, hp: 1500, maxHp: 1500, hitT: 0 };
    this.wood = 40;
    this.wave = 0; this.phase = 'prep'; this.timer = PREP_FIRST;
    this.structs = []; this.nextSid = 1;
    this.queue = []; this.spawnAcc = 0; this.dirs = [];
    this.left = new Map();         // bois restant des arbres entamés
    this.removedVer = 0;
    w.props.removed = new Set();
  }

  /* ---------- construction ---------- */
  // Rectangle orienté (barricades) : point le plus proche, pour les collisions
  closest(s, x, y) {
    const c = Math.cos(s.rot), sn = Math.sin(s.rot), dx = x - s.x, dy = y - s.y;
    const lx = dx * c + dy * sn, ly = -dx * sn + dy * c, B = BUILD[s.type];
    const qx = Math.max(-B.len / 2, Math.min(B.len / 2, lx)), qy = Math.max(-B.th / 2, Math.min(B.th / 2, ly));
    return [s.x + qx * c - qy * sn, s.y + qx * sn + qy * c];
  }
  // Distance (et direction de sortie) d'un cercle à une construction ; < 0 si chevauchement
  gap(s, x, y, r) {
    const B = BUILD[s.type];
    if (B.len) {
      const [qx, qy] = this.closest(s, x, y), dx = x - qx, dy = y - qy, d = Math.hypot(dx, dy);
      return [d - r, d > 1e-4 ? dx / d : Math.cos(s.rot + Math.PI / 2), d > 1e-4 ? dy / d : Math.sin(s.rot + Math.PI / 2)];
    }
    const dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy) || 1e-4;
    return [d - r - B.r, dx / d, dy / d];
  }
  canBuild(type, x, y, rot) {
    const B = BUILD[type];
    if (!B) return 'inconnu';
    if (this.wood < B.wood) return 'bois';
    if (Math.hypot(x, y) > BASE_ARENA - 120) return 'loin';
    const rad = B.len ? B.len / 2 : B.r;
    if (Math.hypot(x - this.flag.x, y - this.flag.y) < this.flag.r + rad + 18) return 'drapeau';
    const probe = { type, x, y, rot, hp: 1 };
    for (const s of this.structs) {
      const R = BUILD[s.type].len ? BUILD[s.type].len / 2 : BUILD[s.type].r;
      if (Math.hypot(s.x - x, s.y - y) > R + rad + 4) continue;
      // test précis : quelques points de la nouvelle pièce contre l'ancienne
      const pts = B.len ? [-0.4, -0.15, 0.15, 0.4].map(t => [x + Math.cos(rot) * B.len * t, y + Math.sin(rot) * B.len * t]) : [[x, y]];
      for (const [px, py] of pts) if (this.gap(s, px, py, B.len ? 3 : B.r)[0] < 0) return 'place';
    }
    const tmp = [0, 0];
    this.w.props.collide(x, y, B.len ? B.th : B.r, tmp);
    if (Math.hypot(tmp[0] - x, tmp[1] - y) > 1) return 'arbre';
    return null;
  }
  build(p, type, x, y, rot) {
    x = Math.round(x / 8) * 8; y = Math.round(y / 8) * 8;
    rot = Math.round((rot || 0) / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.hypot(x - p.x, y - p.y) > 380) return 'loin';
    const why = this.canBuild(type, x, y, rot);
    if (why) return why;
    const B = BUILD[type];
    this.wood -= B.wood;
    const s = { id: this.nextSid++, type, x, y, rot, hp: B.hp, maxHp: B.hp, owner: p.id, cd: 0, aim: 0, hitT: 0, spikeT: 0 };
    this.structs.push(s);
    this.w.emit({ e: 'built', type, x, y, sid: s.id });
    return null;
  }
  demolish(p, sid) {
    const s = this.structs.find(q => q.id === sid);
    if (!s || Math.hypot(s.x - p.x, s.y - p.y) > 400) return false;
    this.wood += Math.floor(BUILD[s.type].wood * 0.5 * s.hp / s.maxHp);
    s.hp = 0; s.dead = true;
    this.w.emit({ e: 'sbreak', type: s.type, x: s.x, y: s.y, sid: s.id, quiet: true });
    this.structs = this.structs.filter(q => !q.dead);
    return true;
  }
  // Repousse un cercle hors des constructions solides ; renvoie la construction touchée
  collide(o, r, onlySolid = true) {
    let hit = null;
    for (const s of this.structs) {
      if (onlySolid && !BUILD[s.type].solid) continue;
      if (Math.abs(s.x - o.x) > 90 || Math.abs(s.y - o.y) > 90) continue;
      const [g, nx, ny] = this.gap(s, o.x, o.y, r);
      if (g < 0) { o.x -= nx * g; o.y -= ny * g; hit = s; }
    }
    const f = this.flag, dx = o.x - f.x, dy = o.y - f.y, d = Math.hypot(dx, dy) || 1e-4, rr = f.r + r;
    if (d < rr) { o.x = f.x + dx / d * rr; o.y = f.y + dy / d * rr; }
    return hit;
  }
  damage(s, v) {
    if (s.dead) return;
    s.hp -= v; s.hitT = 0.15;
    if (s.hp <= 0) {
      s.dead = true;
      this.w.emit({ e: 'sbreak', type: s.type, x: s.x, y: s.y, sid: s.id });
    }
  }

  /* ---------- zombies ---------- */
  // Cible d'un zombie : le survivant tout proche, sinon le drapeau
  target(e) {
    const p = this.w.nearestPlayer(e.x, e.y);
    if (p && (p.x - e.x) ** 2 + (p.y - e.y) ** 2 < 250 * 250) return p;
    return this.flag;
  }
  afterMove(e, dt) {
    const blocked = this.collide(e, e.r * 0.9);
    e.atk = 0;
    if (blocked) {
      e.atk = 1;
      this.damage(blocked, e.dmg * (e.boss ? 3 : e.type === 'giant' ? 2 : 1) * 0.9 * dt);
    }
    const f = this.flag, d = Math.hypot(e.x - f.x, e.y - f.y);
    if (d < f.r + e.r + 6) {
      e.atk = 1;
      f.hp -= e.dmg * (e.boss ? 3 : 1) * 0.8 * dt;
      f.hitT -= dt;
      if (f.hitT <= 0) { f.hitT = 0.6; this.w.emit({ e: 'flaghit', hp: f.hp }); }
    }
    // pieux : blessent et ralentissent
    for (const s of this.structs) {
      if (s.type !== 'spikes' || s.dead) continue;
      if ((s.x - e.x) ** 2 + (s.y - e.y) ** 2 > (BUILD.spikes.r + e.r) ** 2) continue;
      e.slowT = 0.3;
      e.spikeT = (e.spikeT || 0) + dt;
      if (e.spikeT >= 0.25) {
        e.spikeT = 0;
        this.w.hurt(e, BUILD.spikes.dps * 0.25, 0, 0, this.w.player(s.owner));
        this.damage(s, 2.5);
      }
    }
  }

  /* ---------- vagues ---------- */
  startWave() {
    this.wave++; this.phase = 'wave';
    const n = this.wave, rng = this.w.rng;
    const count = Math.round(10 + n * 7 + Math.pow(n, 1.35) * 2);
    const nd = Math.min(4, 1 + Math.floor((n - 1) / 2));
    this.dirs = [];
    for (let i = 0; i < nd; i++) this.dirs.push(rng.next() * TAU);
    this.queue = [];
    for (let i = 0; i < count; i++) {
      const r = rng.next();
      let type = 'walker';
      if (n >= 2 && r < 0.25) type = 'crawler';
      if (n >= 3 && r > 0.82) type = 'brute';
      if (n >= 4 && r > 0.93) type = 'spitter';
      if (n >= 5 && r > 0.975) type = 'giant';
      this.queue.push({ type, dir: this.dirs[i % nd] });
    }
    if (n % 5 === 0) this.queue.push({ type: 'boss', dir: this.dirs[0] });
    this.spawnAcc = 0;
    this.w.emit({ e: 'wave', n, dirs: this.dirs.map(a => +a.toFixed(3)) });
  }
  endWave() {
    this.phase = 'prep'; this.timer = PREP;
    const bonus = 15 + 5 * this.wave;
    this.wood += bonus;
    this.w.emit({ e: 'waveEnd', n: this.wave, bonus });
  }
  skipPrep() { if (this.phase === 'prep') this.timer = Math.min(this.timer, 0.01); }

  /* ---------- couper du bois / réparer ---------- */
  nearestTree(p) {
    const F = this.w.props, C = F.cell, cx = Math.floor(p.x / C), cy = Math.floor(p.y / C);
    let best = null, bd = 1e9;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      for (const pr of F.props(i, j)) {
        if (pr.gone || !WOOD[pr.kind]) continue;
        const d = Math.hypot(pr.x - p.x, pr.y - p.y) - (pr.solid || 10);
        if (d < 46 && d < bd) { bd = d; best = pr; }
      }
    }
    return best;
  }
  use(p, dt) {
    p.chopping = 0;
    const tr = this.nearestTree(p);
    if (tr) {
      p.chopping = 1;
      p.aimTo = Math.atan2(tr.y - p.y, tr.x - p.x); p.aimT = 0.3;
      p.chopT = (p.chopT || 0) + dt;
      if (p.chopT >= 0.42) {
        p.chopT = 0;
        const left = (this.left.has(tr.key) ? this.left.get(tr.key) : Math.round(WOOD[tr.kind] * tr.sc)) - 3;
        this.wood += 3;
        this.w.emit({ e: 'chop', pid: p.id, x: tr.x, y: tr.y });
        if (left <= 0) {
          tr.gone = true; tr.solid = 0;
          this.w.props.removed.add(tr.key);
          this.left.delete(tr.key);
          this.removedVer++;
          this.w.emit({ e: 'felled', key: tr.key, kind: tr.kind, x: tr.x, y: tr.y });
        } else this.left.set(tr.key, left);
      }
      return;
    }
    // sinon : réparer la construction abîmée la plus proche (1 bois pour 15 PV)
    let s = null, bd = 80;
    for (const q of this.structs) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (q.hp < q.maxHp && d < bd) { bd = d; s = q; } }
    if (s && this.wood > 0) {
      const h = Math.min(s.maxHp - s.hp, 75 * dt);
      s.hp += h; p.repairAcc = (p.repairAcc || 0) + h;
      while (p.repairAcc >= 15 && this.wood > 0) { p.repairAcc -= 15; this.wood--; }
      p.chopping = 2;
    }
  }

  /* ---------- pas de simulation ---------- */
  step(dt) {
    const w = this.w;
    if (this.phase === 'prep') {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
    } else {
      const rate = 3 + this.wave * 0.7;
      this.spawnAcc += rate * dt;
      while (this.spawnAcc >= 1 && this.queue.length && w.enemies.length < w.maxEnemies) {
        this.spawnAcc -= 1;
        const q = this.queue.shift(), a = q.dir + w.rng.range(-0.35, 0.35), R = BASE_ARENA - 140 + w.rng.range(-40, 40);
        w.spawnEnemy(q.type, this.flag.x + Math.cos(a) * R, this.flag.y + Math.sin(a) * R);
      }
      if (!this.queue.length && !w.enemies.some(e => !e.dead)) this.endWave();
    }
    // tourelles
    for (const s of this.structs) {
      s.hitT = Math.max(0, s.hitT - dt);
      if (s.type !== 'turret' || s.dead) continue;
      s.cd -= dt;
      const B = BUILD.turret, tg = w.nearest(s.x, s.y, B.range);
      if (tg) {
        const a = Math.atan2(tg.y - s.y, tg.x - s.x);
        s.aim = a;
        if (s.cd <= 0) {
          s.cd = B.cd;
          const ox = s.x + Math.cos(a) * 26, oy = s.y + Math.sin(a) * 26;
          w.bullets.push({ x: ox, y: oy, vx: Math.cos(a) * 760, vy: Math.sin(a) * 760, r: 4, dmg: B.dmg * (1 + 0.04 * this.wave), pierce: 0, hits: [], life: 0.7, rage: false, kb: 0.15, pellet: false, dead: false, pid: s.owner });
          w.emit({ e: 'tfire', sid: s.id, x: ox, y: oy, a: +a.toFixed(3) });
        }
      } else if (s.cd < 0) s.cd = 0;
    }
    this.structs = this.structs.filter(s => !s.dead);
    // les survivants ne traversent pas les constructions ; [E] coupe du bois ou répare
    for (const p of w.players) {
      if (p.down || p.out) { p.chopping = 0; continue; }
      this.collide(p, p.r);
      if (p.input.use) this.use(p, dt); else { p.chopping = 0; p.chopT = 0; }
    }
    if (this.flag.hp <= 0 && !w.over) {
      this.flag.hp = 0;
      w.over = true; w.winner = null;
      w.emit({ e: 'flaglost', wave: this.wave });
    }
  }
  // État compact pour l'affichage
  view() { return this; }
}
