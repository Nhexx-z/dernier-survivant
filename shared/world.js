// Simulation du jeu (autorité unique) : exécutée par le navigateur en solo, par le serveur en ligne.
// Aucun accès au DOM, au son ou au rendu : tout ce qui doit se voir ou s'entendre sort sous forme d'événements.
import {
  TAU, ZT, ZT_BY_N, W, UPG, UPGS, EVOS, FILLERS, INFINITE, INF, PERMS, permEff, WEAPON_IDS, MAX_WEAPONS, MAPS, MODES, ABIL_CD,
  shipById, mapById, xpFor, hpMul, MAX_ENEMIES, nightAt, BLOOD_T,
} from './data.js';
import { Rng } from './rng.js';
import { PropField } from './obstacles.js';
import { Base } from './base.js';

const CELL = 64;
const gkey = (cx, cy) => cx * 100003 + cy;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
// Retire sans allouer les éléments qui ne passent pas le test (l'ordre n'importe pas)
function sweep(arr, keep) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) { const o = arr[i]; if (keep(o)) arr[w++] = o; }
  arr.length = w;
}
const alive = o => !o.dead;

export class World {
  /**
   * @param {object} o
   * @param {'solo'|'coop'|'versus'} o.mode
   * @param {string} o.map      identifiant du lieu
   * @param {number} o.seed     graine aléatoire
   * @param {boolean} o.online  limites adaptées au réseau
   */
  constructor(o = {}) {
    this.mode = MODES[o.mode] ? o.mode : 'solo';
    this.rules = MODES[this.mode];
    this.map = mapById(o.map);
    this.rng = new Rng(o.seed || 1);
    this.online = !!o.online;
    this.maxEnemies = this.online ? MAX_ENEMIES.online : MAX_ENEMIES.local;
    this.props = new PropField(this.map.id, this.rules.base ? 340 : 150);
    this.spawnR = o.spawnR || 760;   // distance d'apparition (hors de l'écran)
    this.arena = this.rules.arena;    // rayon de l'arène (0 = monde infini)
    this.t = 0; this.tick = 0; this.over = false; this.winner = null; this.started = o.started !== false;
    this.players = []; this.enemies = []; this.bullets = []; this.flames = []; this.rockets = []; this.ebullets = [];
    this.gems = []; this.coins = []; this.drops = []; this.holes = []; this.blades = [];
    this.events = [];
    this.grid = new Map();
    this.nextId = 1;
    this.spawnAcc = 0; this.nextSwarm = 60; this.nextBoss = 150; this.bossKills = 0;
    this.cx = 0; this.cy = 0;
    this._tmp = [0, 0]; this._cand = [];
    this.base = this.rules.base ? new Base(this) : null;
    for (const p of o.players || []) this.addPlayer(p);
  }

  /* ---------- Joueurs ---------- */
  addPlayer(d) {
    const sh = shipById(d.ship), perm = sanitizePerm(d.perm, this.mode === 'versus');
    const n = this.players.length;
    let x = n * 46, y = 0;
    if (this.mode === 'versus') { const a = (d.slot ?? n) / Math.max(2, d.total || 8) * TAU; x = Math.cos(a) * 650; y = Math.sin(a) * 650; }
    else if (n > 0 && this.players[0]) { x = this.players[0].x + (n % 2 ? 46 : -46); y = this.players[0].y + (n > 1 ? 40 : 0); }
    const maxHp = 100 + 20 * (perm.hp || 0) + (this.mode === 'versus' ? Math.round(sh.hp / 2) : sh.hp);
    const p = {
      id: d.id ?? n, name: String(d.name || 'Survivant').slice(0, 16), ship: sh.id, color: d.color || null,
      x, y, r: 14, hp: maxHp, maxHp, inv: 1.5, ghost: 0, spdMul: sh.spd, perm,
      face: 0, aim: 0, aimTo: 0, aimT: 0, lmx: 1, lmy: 0, dashT: 0, dvx: 0, dvy: 0, dashCd: 0,
      recoil: 0, muzzle: 0, flameOn: 0, flameAcc: 0, flameA: 0, moving: false, down: false, downT: 0, out: false, place: 0,
      input: { mx: 0, my: 0, ax: 1, ay: 0, aim: false },
      cd: { blaster: 0, shotgun: 0.3, rocket: 1, nova: 1.5, bolt: 1 },
      up: Object.assign({}, sh.start), evo: {}, orbitAng: 0,
      xp: 0, lvl: 1, xpNext: xpFor(1), pendingLv: 0, chestLv: 0, opts: null, optsFromChest: false, rerolls: Math.floor(perm.reroll || 0), inf: {},
      charge: 0, abOver: 0, abHole: 0, overT: 0,
      kills: 0, dmgDone: 0, runCoins: 0, coinsBonus: 0, gemsRun: 0, novaCount: 0, eliteKills: 0, bossKills: 0,
      combo: 0, comboT: 0, bestCombo: 0, nextComboMs: 50, multi: 0, multiT: 0, gemChain: 0, gemT: 9,
      curse: 0, connected: true, revived: false,
    };
    // En coop, les nouveaux venus profitent du niveau de l'équipe
    if (this.rules.sharedXp && this.players.length) {
      const ref = this.players[0];
      p.lvl = ref.lvl; p.xp = ref.xp; p.xpNext = ref.xpNext; p.pendingLv = Math.min(4, ref.lvl - 1);
    }
    this.players.push(p);
    return p;
  }
  removePlayer(id) {
    const i = this.players.findIndex(p => p.id === id);
    if (i < 0) return;
    const p = this.players[i];
    if (this.mode === 'versus' && !p.out && this.started) this.eliminate(p);
    if (this.mode !== 'versus') this.players.splice(i, 1);
    else p.connected = false;
    this.checkEnd();
  }
  player(id) { for (const p of this.players) if (p.id === id) return p; return null; }
  setInput(id, inp) {
    const p = this.player(id);
    if (!p || !inp) return;
    let mx = +inp.mx || 0, my = +inp.my || 0;
    const l = Math.hypot(mx, my);
    if (!isFinite(l)) return;
    if (l > 1) { mx /= l; my /= l; }
    p.input.mx = mx; p.input.my = my;
    const ax = +inp.ax || 0, ay = +inp.ay || 0, al = Math.hypot(ax, ay);
    p.input.aim = !!inp.aim && al > 0.01 && isFinite(al);
    p.input.fire = !!inp.fire; p.input.use = !!inp.use; p.input.auto = !!inp.auto;
    if (p.input.aim) { p.input.ax = ax / al; p.input.ay = ay / al; }
  }
  stats(p) {
    const u = p.up, pm = p.perm, od = p.overT > 0, inf = p.inf || {};
    return {
      dmg: (1 + 0.10 * (pm.dmg || 0)) * (1 + 0.15 * (u.might || 0)) * (1 + 0.08 * (inf.xdmg || 0)),
      cdMul: (od ? 0.4 : 1) / ((1 + 0.10 * (u.haste || 0)) * (1 + 0.06 * (inf.xrate || 0))),
      speed: 210 * (1 + 0.06 * (pm.spd || 0)) * (1 + 0.10 * (u.boots || 0)) * (od ? 1.15 : 1) * p.spdMul,
      magnet: 110 * (1 + 0.25 * (pm.magnet || 0)) * (1 + 0.40 * (u.magnet || 0)) * (1 + 0.15 * (inf.xmag || 0)),
      area: (1 + 0.15 * (u.area || 0)) * (1 + 0.08 * (inf.xarea || 0)),
      xpMul: 1 + 0.10 * (pm.xp || 0),
      regen: 0.4 * (pm.regen || 0),
    };
  }
  abilityMul(p) { return (1 - 0.08 * (p.perm.ultcd || 0)) * (1 - 0.1 * (p.up.focus || 0)); }
  activePlayers() { let n = 0; for (const p of this.players) if (!p.down && !p.out) n++; return n; }
  nearestPlayer(x, y) {
    let best = null, bd = Infinity;
    for (const q of this.players) {
      if (q.down || q.out) continue;
      const d = (q.x - x) ** 2 + (q.y - y) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  emit(e) { if (this.events.length < 4000) this.events.push(e); }
  banner(text, pid) { this.emit({ e: 'banner', text, pid: pid ?? -1 }); }

  /* ---------- Ennemis ---------- */
  // Temps « de difficulté » : en classé la menace monte 40 % plus vite pour des parties de ~10 min
  dt2() { return this.mode === 'versus' ? this.t * 1.4 : this.t; }
  spawnEnemy(type, x, y, near) {
    const T = ZT[type], t = this.dt2(), rng = this.rng;
    if (x === undefined) {
      const tgt = near || this.randomActive();
      if (!tgt) return null;
      const a = rng.next() * TAU, d = this.spawnR + rng.range(40, 120);
      x = tgt.x + Math.cos(a) * d; y = tgt.y + Math.sin(a) * d;
    }
    if (this.arena) { const d = Math.hypot(x, y), lim = this.arena - 30; if (d > lim) { x *= lim / d; y *= lim / d; } }
    const M = this.map.mod;
    const elite = !T.boss && t > 60 && rng.next() < M.elite * (1 + t / 400);
    const sz = rng.range(T.smin, T.smax);
    const nP = Math.max(1, this.players.length);
    let hp = T.hp * hpMul(t) * M.hp * sz * sz * (elite ? 5 : 1) * (this.mode === 'coop' ? 1 + 0.45 * (nP - 1) : 1);
    if (T.boss) hp *= 1 + 0.6 * this.bossKills;
    const blood = t > BLOOD_T ? Math.min(1.6, 1 + (t - BLOOD_T) / 500) : 1;
    const spd = T.spd * M.spd * (1 + Math.min(t / 600, 1) * 0.35) * blood * Math.pow(1 / sz, 0.6) * (elite ? 0.9 : 1);
    const e = {
      id: (this.nextId = (this.nextId % 65535) + 1), type, tn: T.n, x, y, r: T.r * sz * (elite ? 1.3 : 1), sz, hp, maxHp: hp, spd,
      dmg: T.dmg * (1 + t / 400 + (t > 600 ? (t - 600) / 300 : 0)) * sz * (elite ? 1.4 : 1),
      xp: Math.max(1, Math.round(T.xp * sz * sz)) * (elite ? 6 : 1), elite, cursed: false,
      flash: 0, kx: 0, ky: 0, orbT: -9, fireT: -9, burn: 0, burnT: 0, burnDps: 0, lastHit: -1,
      shooter: !!T.shooter, shoot: rng.range(1.5, 3), boss: !!T.boss, ang: 0, walk: rng.next() * 4, dead: false,
    };
    this.enemies.push(e);
    return e;
  }
  randomActive() {
    let n = 0;
    for (const p of this.players) if (!p.down && !p.out) n++;
    if (!n) return null;
    let k = this.rng.int(n);
    for (const p of this.players) if (!p.down && !p.out && k-- === 0) return p;
    return null;
  }
  pickType() {
    const t = this.t, r = this.rng.next(), id = this.map.id;
    const city = id === 'ville', forest = id === 'foret', grave = id === 'cimetiere';
    if (t > (grave ? 120 : 240) && r < (grave ? 0.08 : 0.05)) return 'giant';
    if (t > (city ? 110 : 150) && r < (city ? 0.22 : 0.16)) return 'spitter';
    if (t > 90 && r < (city ? 0.36 : 0.28)) return 'brute';
    if (t > (forest ? 20 : 40) && r < (forest ? 0.62 : 0.5)) return 'crawler';
    return 'walker';
  }
  buildGrid() {
    const g = this.grid;
    for (const a of g.values()) a.length = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const k = gkey(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
      let a = g.get(k);
      if (!a) { a = []; g.set(k, a); }
      a.push(e);
    }
    if (g.size > 6000) for (const [k, a] of g) if (!a.length) g.delete(k);
  }
  forNear(x, y, fn) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      const arr = this.grid.get(gkey(i, j));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k++) { const e = arr[k]; if (!e.dead && fn(e) === true) return; }
    }
  }
  nearest(x, y, maxD) {
    let best = null, bd = maxD * maxD;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  hurt(e, dmg, kx, ky, src, burn) {
    if (e.dead) return;
    const crit = !burn && this.rng.next() < 0.1;
    if (crit) dmg *= 2;
    e.hp -= dmg; e.flash = burn ? Math.max(e.flash, 0.03) : 0.08;
    if (src) { src.dmgDone += dmg; e.lastHit = src.id; }
    const kb = e.boss ? 0.05 : (e.type === 'brute' || e.type === 'giant' || e.elite ? 0.4 : 1);
    e.kx += kx * kb; e.ky += ky * kb;
    if (!burn || this.rng.next() < 0.3) this.emit({ e: 'hit', x: e.x, y: e.y, h: e.r * 3.4, v: Math.round(dmg), crit, burn: !!burn, pid: src ? src.id : -1 });
    if (e.hp <= 0) this.killEnemy(e, src);
  }
  killEnemy(e, src) {
    e.dead = true;
    const killer = src || this.player(e.lastHit);
    this.emit({ e: 'kill', id: e.id, x: e.x, y: e.y, type: e.type, r: e.r, elite: e.elite, boss: e.boss, burn: e.burn > 0, ang: e.ang, pid: killer ? killer.id : -1 });
    if (killer) {
      const p = killer;
      p.kills++;
      p.combo++; p.comboT = 2.5; p.bestCombo = Math.max(p.bestCombo, p.combo);
      p.multi = p.multiT > 0 ? p.multi + 1 : 1; p.multiT = 0.4;
      if (p.combo >= p.nextComboMs) {
        const ms = p.nextComboMs;
        p.nextComboMs = ms < 100 ? 100 : ms + 100;
        p.xp += p.xpNext * 0.25;
        this.emit({ e: 'combo', pid: p.id, n: ms });
      }
      const cg = 1 + 0.15 * (p.up.focus || 0);
      p.charge = Math.min(100, p.charge + (e.boss ? 40 : (e.elite ? 6 : 1.2) / (1 + this.t / 150)) * cg);
      if (this.mode === 'versus' && !e.cursed) {
        p.curse += e.boss ? 25 : e.elite ? 6 : 1;
        if (p.curse >= 70) { p.curse = 0; this.sendCurse(p); }
      }
      if (e.elite) p.eliteKills++;
      if (e.boss) { p.bossKills++; p.gemsRun++; }
    }
    this.dropGem(e.x, e.y, e.xp);
    if (e.boss) {
      this.bossKills++;
      this.drops.push({ id: this.nextId++, x: e.x, y: e.y, type: 'chest', t: 0, dead: false });
      this.dropCoins(e.x, e.y, 14, 2);
      this.emit({ e: 'boom', x: e.x, y: e.y, r: 200, big: true });
      this.banner('MASTODONTE ABATTU', killer ? killer.id : -1);
    } else {
      const r = this.rng.next();
      if (e.elite) this.dropCoins(e.x, e.y, 5, 1);
      else if (r < 0.04) this.dropCoins(e.x, e.y, 1, 1);
      const r2 = this.rng.next();
      if (r2 < (e.elite ? 0.35 : 0.012)) this.drops.push({ id: this.nextId++, x: e.x, y: e.y, type: 'heal', t: 0, dead: false });
      else if (r2 < (e.elite ? 0.45 : 0.016)) this.drops.push({ id: this.nextId++, x: e.x, y: e.y, type: 'magnet', t: 0, dead: false });
    }
  }
  // Mode compétitif : les tueries d'un joueur envoient une meute maudite vers le rival le mieux placé
  sendCurse(from) {
    let tgt = null;
    for (const q of this.players) if (q !== from && !q.out && (!tgt || q.kills > tgt.kills)) tgt = q;
    if (!tgt) return;
    const n = 4 + Math.min(6, Math.floor(this.t / 90));
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU, e = this.spawnEnemy(i === 0 && this.t > 180 ? 'brute' : 'walker', tgt.x + Math.cos(a) * 420, tgt.y + Math.sin(a) * 420);
      if (e) { e.cursed = true; e.elite = true; e.hp *= 2.5; e.maxHp = e.hp; e.spd *= 1.15; e.xp = 2; }
    }
    this.emit({ e: 'curse', from: from.id, to: tgt.id });
  }
  dropGem(x, y, v) {
    const cap = this.online ? 160 : 300;
    if (this.gems.length >= cap) {
      let best = this.gems[0], bd = Infinity;
      for (const g of this.gems) { const d = (g.x - x) ** 2 + (g.y - y) ** 2; if (d < bd) { bd = d; best = g; } }
      best.v += v;
      return;
    }
    this.gems.push({ id: this.nextId++, x: x + this.rng.range(-4, 4), y: y + this.rng.range(-4, 4), v, mag: false, sp: 0, dead: false, tgt: null });
  }
  dropCoins(x, y, n, v) {
    for (let i = 0; i < n; i++) {
      if (this.coins.length >= 150) { this.coins[this.rng.int(this.coins.length)].v += v; continue; }
      const a = this.rng.next() * TAU, s = this.rng.range(60, 200);
      this.coins.push({ id: this.nextId++, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, h: 14, vh: this.rng.range(170, 280), v, mag: false, sp: 0, t: 0, dead: false });
    }
  }
  hitPlayer(p, dmg) {
    if (p.down || p.out || p.inv > 0 || p.ghost > 0 || this.over) return;
    p.hp -= dmg; p.inv = 0.5;
    this.emit({ e: 'hurt', pid: p.id, x: p.x, y: p.y });
    if (p.hp <= 0) {
      p.hp = 0;
      if (this.base) {
        p.down = true; p.downT = 8; p.dashT = 0;
        this.emit({ e: 'down', pid: p.id, x: p.x, y: p.y });
      } else if (this.mode === 'coop' && this.activePlayers() > 1) {
        p.down = true; p.downT = 10; p.dashT = 0;
        this.emit({ e: 'down', pid: p.id, x: p.x, y: p.y });
      } else if (this.mode === 'versus') this.eliminate(p);
      else {
        p.down = true; p.downT = 0;
        this.over = true;
        this.emit({ e: 'over' });
      }
    }
  }
  eliminate(p) {
    if (p.out) return;
    let n = 0;
    for (const q of this.players) if (!q.out) n++;
    p.out = true; p.down = true; p.place = n; p.hp = 0;
    this.emit({ e: 'dead', pid: p.id, place: n, x: p.x, y: p.y });
    this.checkEnd();
  }
  checkEnd() {
    if (this.over || !this.started) return;
    if (this.mode === 'versus') {
      const left = this.players.filter(q => !q.out);
      const total = this.players.length;
      if ((total >= 2 && left.length <= 1) || left.length === 0) {
        if (left[0]) { left[0].place = 1; this.winner = left[0].id; }
        this.over = true;
        this.emit({ e: 'over', winner: this.winner });
      }
    } else if (this.mode === 'coop' && this.players.length && this.players.every(q => q.down)) {
      this.over = true;
      this.emit({ e: 'over' });
    }
  }
  // Seconde chance (solo / coop) : tout le monde revient avec 60 % de vie et une explosion
  revive() {
    if (!this.over || this.mode === 'versus') return false;
    this.over = false;
    for (const p of this.players) { p.down = false; p.hp = Math.round(p.maxHp * 0.6); p.inv = 2.5; p.revived = true; }
    const p = this.players[0];
    const R = this.spawnR * 1.15;
    this.bigBlast(R, (200 + 40 * p.lvl) * this.stats(p).dmg, 900, this.cx, this.cy, p);
    this.emit({ e: 'mega', x: this.cx, y: this.cy, r: R, col: '#ff8fb8', pid: p.id, revive: true });
    return true;
  }

  /* ---------- Compétences ---------- */
  ability(id, ab) {
    const p = this.player(id);
    if (!p || p.down || p.out || this.over) return false;
    const st = this.stats(p), am = this.abilityMul(p);
    if (ab === 'dash') {
      if (p.dashCd > 0) return this.deny(p);
      p.dashT = 0.16; p.dvx = p.lmx * 1300; p.dvy = p.lmy * 1300; p.ghost = 0.32;
      p.dashCd = ABIL_CD.dash * am;
      this.emit({ e: 'dash', pid: p.id, x: p.x, y: p.y });
    } else if (ab === 'nova') {
      if (p.charge < 100) return this.deny(p);
      p.charge = 0; p.novaCount++;
      const R = this.spawnR * 1.1;
      this.bigBlast(R, (120 + 22 * p.lvl) * st.dmg, 600, p.x, p.y, p);
      this.emit({ e: 'mega', x: p.x, y: p.y, r: R, col: '#ffffff', pid: p.id });
    } else if (ab === 'over') {
      if (p.abOver > 0) return this.deny(p);
      p.overT = 6; p.abOver = ABIL_CD.over * am;
      this.emit({ e: 'rage', pid: p.id, x: p.x, y: p.y });
    } else if (ab === 'hole') {
      if (p.abHole > 0) return this.deny(p);
      this.holes.push({ id: this.nextId++, x: p.x + Math.cos(p.face) * 170, y: p.y + Math.sin(p.face) * 170, r: 210 * st.area, life: 4, t: 0, tick: 0, dead: false, pid: p.id });
      p.abHole = ABIL_CD.hole * am;
      this.emit({ e: 'tornado', pid: p.id });
    } else return false;
    return true;
  }
  deny(p) { this.emit({ e: 'deny', pid: p.id }); return false; }
  bigBlast(R, dmg, knock, cx, cy, src) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      const ox = e.x - cx, oy = e.y - cy, od = Math.hypot(ox, oy) || 1;
      if (od < R + e.r) this.hurt(e, dmg, ox / od * knock, oy / od * knock, src);
    }
    for (const b of this.ebullets) if (!b.dead && (b.x - cx) ** 2 + (b.y - cy) ** 2 < R * R) b.dead = true;
  }

  /* ---------- Améliorations (montée de niveau) ---------- */
  rollOptions(p) {
    const rng = this.rng;
    const nW = WEAPON_IDS.filter(w => p.up[w]).length;
    const pool = UPGS.filter(u => (p.up[u.id] || 0) < u.max && !(u.weapon && !p.up[u.id] && nW >= MAX_WEAPONS));
    const opts = [];
    const evos = Object.keys(EVOS).filter(w => !p.evo[w] && (p.up[w] || 0) >= UPG[w].max && (p.up[EVOS[w].need] || 0) > 0);
    if (evos.length) opts.push({ kind: 'evo', id: rng.pick(evos), gain: 1, rar: 'evo' });
    while (opts.length < 3 && pool.length) {
      const ws = pool.map(u => (p.up[u.id] ? 1.6 : 1) * (u.weapon && !p.up[u.id] && p.lvl < 12 ? 1.3 : 1));
      let r = rng.next() * ws.reduce((a, b) => a + b, 0), i = 0;
      while (i < pool.length - 1 && r >= ws[i]) { r -= ws[i]; i++; }
      const o = pool.splice(i, 1)[0];
      const room = o.max - (p.up[o.id] || 0), rr = rng.next();
      if (rr < 0.04 && room >= 3) opts.push({ kind: 'up', id: o.id, gain: 3, rar: 'epic' });
      else if (rr < 0.18 && room >= 2) opts.push({ kind: 'up', id: o.id, gain: 2, rar: 'rare' });
      else opts.push({ kind: 'up', id: o.id, gain: 1, rar: '' });
    }
    // Progression sans fin : améliorations illimitées quand il ne reste plus grand-chose à prendre
    const infs = INFINITE.map(x => x.id);
    for (let i = infs.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [infs[i], infs[j]] = [infs[j], infs[i]]; }
    if (opts.length === 3 && p.lvl >= 20 && rng.next() < 0.3) opts[2] = { kind: 'inf', id: infs.pop(), gain: 1, rar: 'inf' };
    if (opts.length < 3 && p.hp < p.maxHp * 0.5) opts.push({ kind: 'filler', id: 'heal', gain: 1, rar: '' });
    while (opts.length < 3 && infs.length) opts.push({ kind: 'inf', id: infs.pop(), gain: 1, rar: 'inf' });
    for (const f of FILLERS) if (opts.length < 3) opts.push({ kind: 'filler', id: f.id, gain: 1, rar: '' });
    return opts;
  }
  prepareLevelUp(p) {
    if (p.opts || p.pendingLv <= 0 || p.out) return;
    p.pendingLv--;
    p.optsFromChest = p.chestLv > 0;
    if (p.chestLv > 0) p.chestLv--;
    p.opts = this.rollOptions(p);
    this.emit({ e: 'levelup', pid: p.id, lvl: p.lvl, chest: p.optsFromChest });
  }
  choose(id, i) {
    const p = this.player(id);
    if (!p || !p.opts) return false;
    const o = p.opts[i | 0];
    if (!o) return false;
    if (o.kind === 'evo') {
      p.evo[o.id] = true;
      this.emit({ e: 'evo', pid: p.id, w: o.id });
    } else if (o.kind === 'inf' && INF[o.id]) {
      p.inf[o.id] = (p.inf[o.id] || 0) + 1;
      if (o.id === 'xhp') { p.maxHp += 20; p.hp = Math.min(p.maxHp, p.hp + 20); }
    } else if (o.id === 'heal') p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.4);
    else if (o.id === 'gold') p.coinsBonus += 15;
    else if (UPG[o.id]) {
      const u = UPG[o.id];
      p.up[o.id] = Math.min(u.max, (p.up[o.id] || 0) + o.gain);
      if (o.id === 'heart') { p.maxHp += 25 * o.gain; p.hp = Math.min(p.maxHp, p.hp + 25 * o.gain); }
    }
    p.opts = null;
    this.emit({ e: 'chosen', pid: p.id, kind: o.kind, id: o.id });
    this.prepareLevelUp(p);
    return true;
  }
  reroll(id) {
    const p = this.player(id);
    if (!p || !p.opts || p.rerolls <= 0) return false;
    p.rerolls--;
    p.opts = this.rollOptions(p);
    this.emit({ e: 'levelup', pid: p.id, lvl: p.lvl, chest: p.optsFromChest, reroll: true });
    return true;
  }

  /* ---------- Armes ---------- */
  aimAt(p, a) { p.aimTo = a; p.aimT = 0.7; }
  targetAngle(p, range) {
    // Tir manuel (Défense de base) : on tire quand le joueur appuie, dans la direction visée
    if (this.rules.manual && !p.input.auto) {
      if (!p.input.fire || p.chopping) return null;
      return p.input.aim ? Math.atan2(p.input.ay, p.input.ax) : p.aim;
    }
    if (p.input.aim) {
      if (!this.nearest(p.x, p.y, range + 120)) return null;
      return Math.atan2(p.input.ay, p.input.ax);
    }
    const tg = this.nearest(p.x, p.y, range);
    return tg ? Math.atan2(tg.y - p.y, tg.x - p.x) : null;
  }
  explode(x, y, R, dmg, src) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      const ox = e.x - x, oy = e.y - y, od = Math.hypot(ox, oy) || 1;
      if (od < R + e.r) this.hurt(e, dmg * (od < R * 0.5 ? 1 : 0.6), ox / od * 380, oy / od * 380, src);
    }
    this.emit({ e: 'boom', x, y, r: R * 0.9 });
  }
  fireWeapons(p, st, dt) {
    const cd = p.cd, E = p.evo, rage = p.overT > 0, rng = this.rng;
    // Pistolet
    const lb = p.up.blaster || 0;
    if (lb) {
      cd.blaster -= dt;
      if (cd.blaster <= 0) {
        const base = this.targetAngle(p, 650);
        if (base !== null) {
          const s = W.blaster(lb), n = s.n + (E.blaster ? 2 : 0);
          this.aimAt(p, base);
          const ox = p.x + Math.cos(base) * 26, oy = p.y + Math.sin(base) * 26, shots = [];
          for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * 0.14;
            this.bullets.push({ x: ox, y: oy, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, r: 5, dmg: s.dmg * st.dmg, pierce: s.pierce + (E.blaster ? 1 : 0), hits: [], life: 1.2, rage, kb: 0.22, pellet: false, dead: false, pid: p.id });
            shots.push(+a.toFixed(3));
          }
          p.recoil = 1; p.muzzle = 0.06;
          cd.blaster = s.cd * st.cdMul * (E.blaster ? 0.5 : 1);
          this.emit({ e: 'fire', w: 'blaster', pid: p.id, x: ox, y: oy, a: shots, sp: 620, life: 1.2, rage });
        } else cd.blaster = 0;
      }
    }
    // Fusil à pompe
    const ls = p.up.shotgun || 0;
    if (ls) {
      cd.shotgun -= dt;
      if (cd.shotgun <= 0) {
        const base = this.targetAngle(p, 400);
        if (base !== null) {
          const s = W.shotgun(ls), n = Math.round(s.n * (E.shotgun ? 1.6 : 1));
          this.aimAt(p, base);
          const ox = p.x + Math.cos(base) * 28, oy = p.y + Math.sin(base) * 28, shots = [];
          for (let i = 0; i < n; i++) {
            const a = base + (i / Math.max(1, n - 1) - 0.5) * s.spread + rng.range(-0.05, 0.05), sp = rng.range(660, 820), life = rng.range(0.34, 0.44);
            this.bullets.push({ x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 4, dmg: s.dmg * st.dmg, pierce: E.shotgun ? 2 : 0, hits: [], life, rage, pellet: true, kb: 0.5, dead: false, pid: p.id });
            shots.push(+a.toFixed(3));
          }
          p.recoil = 1.8; p.muzzle = 0.1;
          cd.shotgun = s.cd * st.cdMul;
          this.emit({ e: 'fire', w: 'shotgun', pid: p.id, x: ox, y: oy, a: shots, sp: 740, life: 0.4, rage });
        } else cd.shotgun = 0;
      }
    }
    // Lance-flammes
    const lf = p.up.flame || 0;
    if (lf) {
      const s = W.flame(lf), reach = 175 * s.len * (E.flame ? 1.6 : 1);
      const base = this.targetAngle(p, reach + 30);
      if (base !== null) {
        this.aimAt(p, base);
        p.flameAcc += dt; p.flameA = base;
        const rate = rage ? 0.022 : 0.035;
        while (p.flameAcc >= rate) {
          p.flameAcc -= rate;
          if (this.flames.length >= 230) continue;
          const a = base + rng.range(-s.cone, s.cone), life = 0.42 * (E.flame ? 1.3 : 1), sp = rng.range(380, 460) * s.len * (E.flame ? 1.25 : 1);
          this.flames.push({ x: p.x + Math.cos(base) * 26, y: p.y + Math.sin(base) * 26, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life,
            dmg: s.dmg * st.dmg, burn: s.burn * st.dmg * (E.flame ? 2 : 1), seed: rng.next(), dead: false, pid: p.id });
        }
        p.flameOn = 0.12;
      } else p.flameAcc = 0;
    }
    // Lance-roquettes : vise les zombies les plus résistants
    const lr = p.up.rocket || 0;
    if (lr) {
      cd.rocket -= dt;
      if (cd.rocket <= 0) {
        const top = this._cand; top.length = 0;
        for (const e of this.enemies) {
          if (e.dead || (e.x - p.x) ** 2 + (e.y - p.y) ** 2 > 700 * 700) continue;
          if (top.length < 6) { top.push(e); top.sort((a, b) => b.hp - a.hp); }
          else if (e.hp > top[5].hp) { top[5] = e; top.sort((a, b) => b.hp - a.hp); }
        }
        if (top.length) {
          const s = W.rocket(lr), n = s.n * (E.rocket ? 3 : 1);
          for (let i = 0; i < n; i++) {
            const tg = top[i % top.length], a0 = Math.atan2(tg.y - p.y, tg.x - p.x) + rng.range(-0.6, 0.6);
            this.rockets.push({ id: this.nextId++, x: p.x, y: p.y, vx: Math.cos(a0) * 240, vy: Math.sin(a0) * 240, tg, life: 2.4, dmg: s.dmg * st.dmg, rad: s.rad * st.area, dead: false, pid: p.id });
          }
          this.aimAt(p, Math.atan2(top[0].y - p.y, top[0].x - p.x));
          p.recoil = 1.2;
          cd.rocket = s.cd * st.cdMul;
          this.emit({ e: 'launch', pid: p.id, n });
        } else cd.rocket = 0.3;
      }
    }
    // Scies circulaires
    const lo = p.up.orbit || 0;
    if (lo) {
      p.orbitAng = (p.orbitAng + 3.2 * dt * (rage ? 1.8 : 1)) % TAU;
      const s = W.orbit(lo), nb = s.n + (E.orbit ? 3 : 0), R = s.rad * st.area, dmg = s.dmg * st.dmg * (E.orbit ? 1.5 : 1);
      for (let k = 0; k < nb; k++) {
        const a = p.orbitAng + k * TAU / nb, bx = p.x + Math.cos(a) * R, by = p.y + Math.sin(a) * R;
        this.blades.push({ x: bx, y: by, pid: p.id });
        this.forNear(bx, by, e => {
          if (this.t - e.orbT < 0.45) return;
          const ex = e.x - bx, ey = e.y - by, rr = e.r + 14;
          if (ex * ex + ey * ey < rr * rr) {
            const ox = e.x - p.x, oy = e.y - p.y, od = Math.hypot(ox, oy) || 1;
            e.orbT = this.t;
            this.hurt(e, dmg, ox / od * 200, oy / od * 200, p);
            this.emit({ e: 'spark', x: bx, y: by, c: 1 });
          }
        });
      }
    }
    // Onde explosive
    const ln = p.up.nova || 0;
    if (ln) {
      cd.nova -= dt;
      if (cd.nova <= 0) {
        const s = W.nova(ln), R = s.rad * st.area * (E.nova ? 1.4 : 1), dmg = s.dmg * st.dmg * (E.nova ? 1.6 : 1);
        for (const e of this.enemies) {
          if (e.dead) continue;
          const ox = e.x - p.x, oy = e.y - p.y, od = Math.hypot(ox, oy) || 1;
          if (od < R + e.r) this.hurt(e, dmg, ox / od * 350, oy / od * 350, p);
        }
        cd.nova = s.cd * st.cdMul;
        this.emit({ e: 'ring', x: p.x, y: p.y, r: R, col: E.nova ? '#ff9a3d' : '#ffd23f', pid: p.id, w: 'nova' });
      }
    }
    // Bobine Tesla
    const lt = p.up.bolt || 0;
    if (lt) {
      cd.bolt -= dt;
      if (cd.bolt <= 0) {
        const vis = this._cand; vis.length = 0;
        for (const e of this.enemies) if (!e.dead && Math.abs(e.x - p.x) < 620 && Math.abs(e.y - p.y) < 480) vis.push(e);
        if (vis.length) {
          const s = W.bolt(lt), n = s.n * (E.bolt ? 2 : 1), dmg = s.dmg * st.dmg, sr = 45 * st.area;
          for (let k = 0; k < n && vis.length; k++) {
            const j = rng.int(vis.length), e = vis[j];
            vis[j] = vis[vis.length - 1]; vis.length--;
            const ex = e.x, ey = e.y;
            this.hurt(e, dmg, 0, 0, p);
            for (const o of this.enemies) {
              if (o === e || o.dead) continue;
              const ox = o.x - ex, oy = o.y - ey, rr = sr + o.r;
              if (ox * ox + oy * oy < rr * rr) this.hurt(o, dmg * 0.5, 0, 0, p);
            }
            this.emit({ e: 'bolt', x0: Math.round(p.x), y0: Math.round(p.y), x1: Math.round(ex), y1: Math.round(ey), s: rng.int(1e6) });
          }
          cd.bolt = s.cd * st.cdMul;
        } else cd.bolt = 0.2;
      }
    }
  }

  /* ---------- Pas de simulation ---------- */
  step(dt) {
    if (this.over || !this.started) return;
    this.t += dt; this.tick++;
    const rng = this.rng;
    // --- Survivants ---
    for (const p of this.players) {
      if (p.out) continue;
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.abOver = Math.max(0, p.abOver - dt); p.abHole = Math.max(0, p.abHole - dt);
      if (p.overT > 0) p.overT = Math.max(0, p.overT - dt);
      if (p.down) {
        if (this.base) {
          p.downT -= dt;
          if (p.downT <= 0) {
            p.down = false; p.hp = Math.round(p.maxHp * 0.7); p.inv = 2.5;
            p.x = this.base.flag.x + rng.range(-40, 40); p.y = this.base.flag.y + 60;
            this.emit({ e: 'up', pid: p.id, x: p.x, y: p.y });
          }
        } else if (this.mode === 'coop' && this.rules.respawn) {
          p.downT -= dt;
          if (p.downT <= 0) {
            const mate = this.nearestPlayer(p.x, p.y);
            if (mate) {
              p.down = false; p.hp = Math.round(p.maxHp * 0.5); p.inv = 2.5;
              p.x = mate.x + rng.range(-30, 30); p.y = mate.y + rng.range(-30, 30);
              this.emit({ e: 'up', pid: p.id, x: p.x, y: p.y });
            }
          }
        }
        continue;
      }
      const st = this.stats(p);
      const mx = p.input.mx, my = p.input.my, moving = mx !== 0 || my !== 0;
      p.moving = moving;
      if (moving) { const l = Math.hypot(mx, my); p.lmx = mx / l; p.lmy = my / l; p.face = Math.atan2(my, mx); }
      if (p.dashT > 0) { p.dashT -= dt; p.x += p.dvx * dt; p.y += p.dvy * dt; }
      else { p.x += mx * st.speed * dt; p.y += my * st.speed * dt; }
      this.props.collide(p.x, p.y, p.r, this._tmp); p.x = this._tmp[0]; p.y = this._tmp[1];
      if (this.arena) { const d = Math.hypot(p.x, p.y), lim = this.arena - p.r; if (d > lim) { p.x *= lim / d; p.y *= lim / d; } }
      p.aimT -= dt;
      const want = p.input.aim ? Math.atan2(p.input.ay, p.input.ax) : p.aimT > 0 ? p.aimTo : p.face;
      p.aim += angDiff(p.aim, want) * Math.min(1, dt * 16);
      p.recoil = Math.max(0, p.recoil - dt * 9);
      p.muzzle = Math.max(0, p.muzzle - dt);
      p.flameOn = Math.max(0, p.flameOn - dt);
      p.inv = Math.max(0, p.inv - dt);
      p.ghost = Math.max(0, p.ghost - dt);
      if (st.regen > 0) p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
      if (p.comboT > 0) { p.comboT -= dt; if (p.comboT <= 0) { p.combo = 0; p.nextComboMs = 50; } }
      if (p.multiT > 0) { p.multiT -= dt; if (p.multiT <= 0) { if (p.multi >= 6) this.emit({ e: 'multi', pid: p.id, n: p.multi }); p.multi = 0; } }
      p.gemT += dt;
    }
    // Les survivants d'une même équipe restent proches ; la « caméra » de la simulation suit leur centre
    let ax = 0, ay = 0, na = 0;
    for (const p of this.players) if (!p.down && !p.out) { ax += p.x; ay += p.y; na++; }
    if (this.mode === 'coop' && na >= 2) {
      const maxD = 900;
      for (const p of this.players) {
        if (p.down || p.out) continue;
        const cx = ax / na, cy = ay / na, dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
        if (d > maxD / 2) { p.x = cx + dx / d * maxD / 2; p.y = cy + dy / d * maxD / 2; }
      }
    }
    if (na) { this.cx = ax / na; this.cy = ay / na; }

    // --- Apparitions ---
    const M = this.map.mod;
    if (this.base) this.base.step(dt);
    else if (this.mode === 'versus') {
      const over = this.t > 300 ? 1 + (this.t - 300) / 60 : 1;
      const rate = Math.min(10, (1.1 + this.t * 0.028) * M.spawn * over) * na;
      this.spawnAcc += rate * dt;
    } else {
      const rate = Math.min(16, (1.0 + this.t * 0.022) * M.spawn * (1 + 0.3 * Math.max(0, na - 1)));
      this.spawnAcc += rate * dt;
    }
    // En classé, chaque survivant a sa propre pression : la limite grandit avec le nombre de joueurs en vie
    const cap = this.mode === 'versus' ? Math.min(720, 110 * Math.max(1, na)) : this.maxEnemies;
    if (this.base) this.spawnAcc = 0;
    while (this.spawnAcc >= 1) { this.spawnAcc -= 1; if (this.enemies.length < cap) this.spawnEnemy(this.pickType()); }
    if (!this.base && this.t >= this.nextSwarm) {
      // Encerclement : un anneau complet de zombies (plus fréquent et plus épais pendant la nuit sanglante)
      const blood = this.dt2() > BLOOD_T;
      this.nextSwarm += blood ? 25 : 60;
      for (const p of this.players) {
        if (p.down || p.out) continue;
        const n = Math.round((20 + Math.floor(this.t / 30) + (blood ? 30 : 0)) / (this.mode === 'versus' ? 1.5 : Math.max(1, na * 0.7))), R = this.spawnR * (blood ? 0.7 : 0.85);
        for (let i = 0; i < n && this.enemies.length < this.maxEnemies + 90; i++) {
          const a = i / n * TAU;
          this.spawnEnemy(blood && i % 4 === 0 ? 'brute' : this.t > 120 ? 'crawler' : 'walker', p.x + Math.cos(a) * R, p.y + Math.sin(a) * R);
        }
      }
      this.emit({ e: 'horde' });
    }
    if (!this.bloodShown && this.dt2() >= BLOOD_T) { this.bloodShown = true; this.emit({ e: 'blood' }); }
    if (!this.base && this.t >= this.nextBoss) {
      this.nextBoss += 150;
      if (this.spawnEnemy('boss')) this.emit({ e: 'boss' });
    }

    // --- Zombies ---
    this.buildGrid();
    const far = this.spawnR + 520, tmp = this._tmp;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const tp = this.base ? this.base.target(e) : this.nearestPlayer(e.x, e.y);
      if (!tp) break;
      let dx = tp.x - e.x, dy = tp.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      e.ang = Math.atan2(dy, dx);
      let mvx = dx, mvy = dy;
      if (e.type === 'spitter') {
        if (d < 240) { mvx = -dx * 0.6; mvy = -dy * 0.6; }
        else if (d < 300) { mvx = 0; mvy = 0; }
      }
      let sx = 0, sy = 0;
      if (!e.boss) {
        const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
        let checks = 0;
        for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
          const arr = this.grid.get(gkey(i, j));
          if (!arr) continue;
          for (let k = 0; k < arr.length && checks < 20; k++) {
            const o = arr[k];
            if (o === e || o.dead) continue;
            checks++;
            const ox = e.x - o.x, oy = e.y - o.y, rr = e.r + o.r, d2 = ox * ox + oy * oy;
            if (d2 < rr * rr) {
              if (d2 < 0.01) { sx += rng.next() - 0.5; sy += rng.next() - 0.5; }
              else { const od = Math.sqrt(d2), f = (rr - od) / rr; sx += ox / od * f; sy += oy / od * f; }
            }
          }
        }
        const sl = Math.hypot(sx, sy);
        if (sl > 2) { sx = sx / sl * 2; sy = sy / sl * 2; }
      }
      if (e.slowT > 0) e.slowT -= dt;
      const slow = (e.burn > 0 ? 0.85 : 1) * (e.slowT > 0 ? 0.45 : 1);
      const vx = mvx * e.spd * slow + sx * 80, vy = mvy * e.spd * slow + sy * 80;
      e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt;
      if (!e.boss && (this.tick + e.id) % 2 === 0) { this.props.collide(e.x, e.y, e.r * 0.8, tmp); e.x = tmp[0]; e.y = tmp[1]; }
      if (this.arena) { const dd = Math.hypot(e.x, e.y), lim = this.arena - e.r; if (dd > lim) { e.x *= lim / dd; e.y *= lim / dd; } }
      if (this.base) this.base.afterMove(e, dt);
      e.walk += dt * Math.hypot(vx, vy) / (e.r * 1.1);
      const kd = Math.min(1, 10 * dt);
      e.kx -= e.kx * kd; e.ky -= e.ky * kd;
      e.flash = Math.max(0, e.flash - dt);
      if (e.burn > 0) {
        e.burn -= dt; e.burnT -= dt;
        if (e.burnT <= 0) {
          e.burnT = 0.33;
          this.hurt(e, e.burnDps * 0.33, 0, 0, this.player(e.lastHit), true);
          if (e.dead) continue;
        }
      }
      if (e.shooter) {
        e.shoot -= dt;
        if (e.shoot <= 0) {
          if (d < 520) {
            if (e.boss) {
              const n = 14, off = rng.next() * TAU;
              for (let k = 0; k < n; k++) {
                const a = off + k * TAU / n;
                this.ebullets.push({ id: this.nextId++, x: e.x, y: e.y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, r: 7, dmg: e.dmg * 0.5, life: 6, dead: false });
              }
            } else this.ebullets.push({ id: this.nextId++, x: e.x, y: e.y, vx: dx * 200, vy: dy * 200, r: 6, dmg: e.dmg, life: 5, dead: false });
            this.emit({ e: 'spit', x: e.x, y: e.y, boss: e.boss });
          }
          e.shoot = e.boss ? 2.6 : rng.range(2.4, 3.4);
        }
      }
      if (tp.ship && d < e.r + tp.r) this.hitPlayer(tp, e.dmg);
      // Zombie trop loin de tous les survivants : il réapparaît plus près (monde infini uniquement)
      if (!e.boss && !this.arena && Math.hypot(e.x - tp.x, e.y - tp.y) > far) {
        const a = rng.next() * TAU, R = this.spawnR + 60;
        e.x = tp.x + Math.cos(a) * R; e.y = tp.y + Math.sin(a) * R;
      }
    }

    // --- Armes ---
    this.blades.length = 0;
    for (const p of this.players) if (!p.down && !p.out) this.fireWeapons(p, this.stats(p), dt);

    // --- Tornades ---
    for (const h of this.holes) {
      h.t += dt; h.tick -= dt;
      const doTick = h.tick <= 0;
      if (doTick) h.tick = 0.25;
      const src = this.player(h.pid), lvl = src ? src.lvl : 1, sd = src ? this.stats(src).dmg : 1;
      const dmg = (18 + 4 * lvl) * sd;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const ox = h.x - e.x, oy = h.y - e.y, d = Math.hypot(ox, oy) || 1;
        if (d < h.r + e.r) {
          const f = (e.boss ? 25 : 320) * (0.35 + 0.65 * Math.max(0, 1 - d / h.r));
          const mv = Math.min(d, f * dt);
          e.x += (ox / d * mv) + (-oy / d) * mv * 0.6; e.y += (oy / d * mv) + (ox / d) * mv * 0.6;
          if (doTick) this.hurt(e, dmg, 0, 0, src);
        }
      }
      if (h.t >= h.life) {
        h.dead = true;
        const R = h.r * 0.7, bd = (60 + 12 * lvl) * sd;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const ox = e.x - h.x, oy = e.y - h.y, od = Math.hypot(ox, oy) || 1;
          if (od < R + e.r) this.hurt(e, bd, ox / od * 500, oy / od * 500, src);
        }
        this.emit({ e: 'boom', x: h.x, y: h.y, r: R });
      }
    }

    // --- Projectiles ---
    for (const b of this.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0) { b.dead = true; continue; }
      const src = this.player(b.pid);
      this.forNear(b.x, b.y, e => {
        if (b.hits.indexOf(e) >= 0) return;
        const ex = e.x - b.x, ey = e.y - b.y, rr = e.r + b.r;
        if (ex * ex + ey * ey < rr * rr) {
          this.hurt(e, b.dmg, b.vx * b.kb, b.vy * b.kb, src);
          b.hits.push(e);
          if (b.hits.length > b.pierce) { b.dead = true; return true; }
        }
      });
    }
    for (const f of this.flames) {
      const fd = Math.max(0, 1 - 1.7 * dt);
      f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= fd; f.vy *= fd; f.life -= dt;
      if (f.life <= 0) { f.dead = true; continue; }
      const fr = 8 + (1 - f.life / f.max) * 18, src = this.player(f.pid);
      this.forNear(f.x, f.y, e => {
        if (this.t - e.fireT < 0.15) return;
        const ex = e.x - f.x, ey = e.y - f.y, rr = e.r + fr;
        if (ex * ex + ey * ey < rr * rr) {
          e.fireT = this.t; e.burn = 2.5; e.burnDps = Math.max(e.burnDps, f.burn);
          if (e.burnT <= 0) e.burnT = 0.33;
          this.hurt(e, f.dmg, f.vx * 0.05, f.vy * 0.05, src);
        }
      });
    }
    for (const r of this.rockets) {
      r.life -= dt;
      if (r.tg && !r.tg.dead) {
        const want = Math.atan2(r.tg.y - r.y, r.tg.x - r.x), cur = Math.atan2(r.vy, r.vx), sp = Math.hypot(r.vx, r.vy);
        const na2 = cur + clamp(angDiff(cur, want), -4.5 * dt, 4.5 * dt), ns = Math.min(760, sp + 950 * dt);
        r.vx = Math.cos(na2) * ns; r.vy = Math.sin(na2) * ns;
      }
      r.x += r.vx * dt; r.y += r.vy * dt;
      let hit = r.life <= 0;
      if (!hit) this.forNear(r.x, r.y, e => { const ex = e.x - r.x, ey = e.y - r.y, rr = e.r + 8; if (ex * ex + ey * ey < rr * rr) { hit = true; return true; } });
      if (hit) { r.dead = true; this.explode(r.x, r.y, r.rad, r.dmg, this.player(r.pid)); }
    }
    for (const b of this.ebullets) {
      if (b.dead) continue;
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0) { b.dead = true; this.emit({ e: 'acid', x: b.x, y: b.y }); continue; }
      for (const p of this.players) {
        if (p.down || p.out || p.inv > 0 || p.ghost > 0) continue;
        const ex = b.x - p.x, ey = b.y - p.y, rr = b.r + p.r - 2;
        if (ex * ex + ey * ey < rr * rr) { b.dead = true; this.emit({ e: 'acid', x: b.x, y: b.y }); this.hitPlayer(p, b.dmg); break; }
      }
    }

    // --- Cristaux, pièces, objets (ramassés par le survivant le plus proche) ---
    for (const g of this.gems) {
      const q = this.nearestPlayer(g.x, g.y);
      if (!q) break;
      const st = this.stats(q), dx = q.x - g.x, dy = q.y - g.y, d = Math.hypot(dx, dy) || 1;
      if (!g.mag && d < st.magnet) g.mag = true;
      if (g.mag) { g.sp += 1100 * dt; const s = Math.min(d, (200 + g.sp) * dt); g.x += dx / d * s; g.y += dy / d * s; }
      if (d < q.r + 10) {
        g.dead = true;
        q.gemChain = q.gemT < 0.5 ? q.gemChain + 1 : 0; q.gemT = 0;
        if (this.rules.sharedXp) { for (const o of this.players) if (!o.out) o.xp += g.v * this.stats(o).xpMul; }
        else q.xp += g.v * st.xpMul;
        this.emit({ e: 'gem', pid: q.id, n: q.gemChain, id: g.id });
      }
    }
    const damp = Math.max(0, 1 - 3 * dt);
    for (const c of this.coins) {
      c.t += dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= damp; c.vy *= damp;
      if (c.mag) c.h += (12 - c.h) * Math.min(1, dt * 8);
      else { c.vh -= 900 * dt; c.h += c.vh * dt; if (c.h < 0) { c.h = 0; c.vh = c.vh < -60 ? -c.vh * 0.45 : 0; c.vx *= 0.55; c.vy *= 0.55; } }
      const q = this.nearestPlayer(c.x, c.y);
      if (!q) break;
      const dx = q.x - c.x, dy = q.y - c.y, d = Math.hypot(dx, dy) || 1;
      if (!c.mag && c.t > 0.35 && d < this.stats(q).magnet * 1.3) c.mag = true;
      if (c.mag) { c.sp += 1300 * dt; const s = Math.min(d, (250 + c.sp) * dt); c.x += dx / d * s; c.y += dy / d * s; }
      if (c.t > 0.35 && d < q.r + 12) { c.dead = true; q.runCoins += c.v; this.emit({ e: 'coin', pid: q.id, v: c.v, x: q.x, y: q.y }); }
      if (c.t > 40) c.dead = true;
    }
    for (const dr of this.drops) {
      dr.t += dt;
      if (dr.type !== 'chest' && dr.t > 60) { dr.dead = true; continue; }
      const q = this.nearestPlayer(dr.x, dr.y);
      if (!q) break;
      if (Math.hypot(q.x - dr.x, q.y - dr.y) < q.r + 20) {
        dr.dead = true;
        if (dr.type === 'heal') {
          const h = Math.min(q.maxHp - q.hp, q.maxHp * 0.3);
          q.hp += h;
          this.emit({ e: 'heal', pid: q.id, v: Math.round(h), x: q.x, y: q.y });
        } else if (dr.type === 'magnet') {
          for (const g of this.gems) g.mag = true;
          for (const c of this.coins) c.mag = true;
          this.emit({ e: 'magnet', pid: q.id });
        } else {
          q.pendingLv++; q.chestLv++; q.coinsBonus += 25;
          this.emit({ e: 'chest', pid: q.id, x: dr.x, y: dr.y });
        }
      }
    }

    // --- Nettoyage (sans allocation) ---
    sweep(this.enemies, alive); sweep(this.bullets, alive); sweep(this.flames, alive); sweep(this.rockets, alive);
    sweep(this.ebullets, b => !b.dead && Math.abs(b.x - this.cx) < 2400 && Math.abs(b.y - this.cy) < 2400);
    sweep(this.gems, alive); sweep(this.coins, alive); sweep(this.drops, alive); sweep(this.holes, alive);

    // --- Niveaux ---
    for (const p of this.players) {
      if (p.out) continue;
      while (p.xp >= p.xpNext) {
        p.xp -= p.xpNext; p.lvl++; p.xpNext = xpFor(p.lvl); p.pendingLv++;
        this.emit({ e: 'lvl', pid: p.id, lvl: p.lvl, x: p.x, y: p.y });
      }
      if (!p.opts && p.pendingLv > 0) this.prepareLevelUp(p);
    }
    this.checkEnd();
  }
  night() { return nightAt(this.map, this.t); }
  // Récompense de fin de partie d'un joueur (même calcul en solo et sur le serveur)
  earnings(p) {
    const greed = 1 + 0.2 * (p.perm.greed || 0);
    return Math.floor((p.kills / 6 + this.t / 8 + p.bossKills * 30 + p.coinsBonus + p.bestCombo / 20 + p.runCoins) * greed * this.map.mult);
  }
}

// Niveaux des bonus permanents → effet réel. En classé, les niveaux « étoile » sont ignorés (équité).
export function sanitizePerm(perm, ranked = false) {
  const out = {};
  if (!perm || typeof perm !== 'object') return out;
  for (const P of PERMS) {
    const v = Math.min(999, Math.floor(+perm[P.id] || 0));
    if (v > 0) out[P.id] = ranked ? Math.min(P.max, v) : permEff(P.id, v);
  }
  return out;
}
export { MAPS, ZT_BY_N };
