// Protocole réseau. Messages de contrôle en JSON ; instantanés de jeu en binaire compact.
import { ZT, ZT_BY_N } from './data.js';

export const PROTOCOL_VERSION = 1;
export const SNAP_HZ = 15;
export const VIEW_R = 1450;            // rayon d'intérêt autour de chaque joueur
const TYPE_SNAP = 1;
const DROP_T = ['heal', 'magnet', 'chest'];
const CLIP = v => (v < -32767 ? -32767 : v > 32767 ? 32767 : Math.round(v));

class Writer {
  constructor(size) { this.buf = new ArrayBuffer(size); this.dv = new DataView(this.buf); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.byteLength) return;
    const nb = new ArrayBuffer(Math.max(this.buf.byteLength * 2, this.o + n));
    new Uint8Array(nb).set(new Uint8Array(this.buf));
    this.buf = nb; this.dv = new DataView(nb);
  }
  u8(v) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; }
  i8(v) { this.ensure(1); this.dv.setInt8(this.o, v < -127 ? -127 : v > 127 ? 127 : Math.round(v)); this.o += 1; }
  u16(v) { this.ensure(2); this.dv.setUint16(this.o, v < 0 ? 0 : v > 65535 ? 65535 : Math.round(v)); this.o += 2; }
  i16(v) { this.ensure(2); this.dv.setInt16(this.o, CLIP(v)); this.o += 2; }
  u32(v) { this.ensure(4); this.dv.setUint32(this.o, v >>> 0); this.o += 4; }
  f32(v) { this.ensure(4); this.dv.setFloat32(this.o, v); this.o += 4; }
  bytes(u8) { this.ensure(u8.length); new Uint8Array(this.buf, this.o, u8.length).set(u8); this.o += u8.length; }
  done() { return this.buf.slice(0, this.o); }
}
class Reader {
  constructor(buf) { this.dv = new DataView(buf); this.o = 0; this.buf = buf; }
  u8() { const v = this.dv.getUint8(this.o); this.o += 1; return v; }
  i8() { const v = this.dv.getInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.dv.getUint16(this.o); this.o += 2; return v; }
  i16() { const v = this.dv.getInt16(this.o); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o); this.o += 4; return v; }
  bytes(n) { const u = new Uint8Array(this.buf, this.o, n); this.o += n; return u; }
}
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const dec = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

/**
 * Encode l'instantané destiné à un joueur (entités proches de lui seulement).
 * @param w      World (serveur)
 * @param me     joueur destinataire (null = spectateur)
 * @param ack    dernier numéro d'entrée traité pour ce joueur (prédiction côté client)
 * @param events événements qui le concernent (tableau d'objets)
 */
export function encodeSnapshot(w, me, ack, events, focus) {
  const W = new Writer(16384);
  const fx = focus.x, fy = focus.y, R = VIEW_R;
  const near = (x, y) => Math.abs(x - fx) < R && Math.abs(y - fy) < R;
  W.u8(TYPE_SNAP); W.u32(w.tick); W.f32(w.t); W.f32(fx); W.f32(fy); W.u32(ack >>> 0);
  W.u8(w.over ? 1 : 0);
  // Joueurs (tous)
  W.u8(w.players.length);
  for (const p of w.players) {
    W.u8(p.id); W.f32(p.x); W.f32(p.y); W.i16(Math.round(p.aim * 1000));
    const f = (p.moving ? 1 : 0) | (p.down ? 2 : 0) | (p.out ? 4 : 0) | (p.dashT > 0 ? 8 : 0) | (p.flameOn > 0 ? 16 : 0) | (p.muzzle > 0 ? 32 : 0) | (p.overT > 0 ? 64 : 0) | (p.inv > 0 ? 128 : 0);
    W.u8(f);
    W.u16(Math.ceil(p.hp)); W.u16(p.maxHp); W.u8(Math.min(255, p.lvl)); W.u8(Math.min(255, Math.round(p.dashT * 1000))); W.u8(Math.round(p.recoil * 100));
    W.u16(p.kills); W.u8(p.place || 0); W.u8(Math.min(255, Math.ceil(p.downT)));
    W.f32(p.lmx); W.f32(p.lmy);
  }
  // Détails du joueur destinataire (HUD)
  if (me) {
    W.u8(1);
    W.f32(me.xp); W.u16(me.xpNext); W.u8(Math.round(me.charge)); W.u16(Math.round(me.dashCd * 100)); W.u16(Math.round(me.abOver * 10)); W.u16(Math.round(me.abHole * 10));
    W.u16(Math.round(me.overT * 100)); W.u16(me.combo); W.u8(Math.round(me.comboT * 50)); W.u16(me.runCoins); W.u8(Math.min(255, Math.round(me.curse))); W.u8(me.gemsRun);
    W.u16(me.bossKills); W.u16(me.bestCombo); W.f32(me.dmgDone); W.u16(me.novaCount); W.u16(me.eliteKills); W.u16(me.coinsBonus); W.f32(me.spdMul * 210 * (1 + 0.1 * (me.up.boots || 0)) * (1 + 0.06 * (me.perm.spd || 0)) * (me.overT > 0 ? 1.15 : 1));
  } else W.u8(0);
  // Zombies
  const zs = [];
  for (const e of w.enemies) if (!e.dead && near(e.x, e.y)) zs.push(e);
  W.u16(zs.length);
  for (const e of zs) {
    W.u16(e.id); W.i16(e.x - fx); W.i16(e.y - fy); W.u8(e.tn); W.u8(Math.min(255, Math.round(e.r * 4))); W.i8(Math.round(e.ang * 40));
    W.u8(Math.max(0, Math.min(255, Math.round(e.hp / e.maxHp * 255))));
    W.u8((e.elite ? 1 : 0) | (e.boss ? 2 : 0) | (e.cursed ? 4 : 0) | (e.burn > 0 ? 8 : 0) | (e.flash > 0 ? 16 : 0));
  }
  // Cristaux
  const gs = w.gems.filter(g => near(g.x, g.y));
  W.u16(gs.length);
  for (const g of gs) { W.i16(g.x - fx); W.i16(g.y - fy); W.u8(g.v >= 20 ? 2 : g.v >= 4 ? 1 : 0); }
  const cs = w.coins.filter(c => near(c.x, c.y)).slice(0, 150);
  W.u8(cs.length);
  for (const c of cs) { W.i16(c.x - fx); W.i16(c.y - fy); W.u8(Math.min(255, Math.round(c.h))); W.u8(c.v > 1 ? 1 : 0); }
  const ds = w.drops.filter(d => near(d.x, d.y)).slice(0, 30);
  W.u8(ds.length);
  for (const d of ds) { W.u8(DROP_T.indexOf(d.type)); W.i16(d.x - fx); W.i16(d.y - fy); }
  const rs = w.rockets.filter(r => near(r.x, r.y)).slice(0, 80);
  W.u8(rs.length);
  for (const r of rs) { W.i16(r.x - fx); W.i16(r.y - fy); W.i16(r.vx); W.i16(r.vy); }
  const bs = w.ebullets.filter(b => !b.dead && near(b.x, b.y)).slice(0, 200);
  W.u8(bs.length);
  for (const b of bs) { W.i16(b.x - fx); W.i16(b.y - fy); W.u8(b.r); W.i16(b.vx); W.i16(b.vy); }
  W.u8(Math.min(8, w.holes.length));
  for (const h of w.holes.slice(0, 8)) { W.i16(h.x - fx); W.i16(h.y - fy); W.u16(h.r); W.u8(Math.round(h.t * 50)); W.u8(Math.round(h.life * 50)); }
  const bl = w.blades.filter(b => near(b.x, b.y)).slice(0, 60);
  W.u8(bl.length);
  for (const b of bl) { W.i16(b.x - fx); W.i16(b.y - fy); }
  // Événements (JSON)
  const ev = events && events.length ? enc.encode(JSON.stringify(events)) : new Uint8Array(0);
  W.u32(ev.length); W.bytes(ev);
  return W.done();
}

export function decodeSnapshot(buf) {
  const R = new Reader(buf);
  if (R.u8() !== TYPE_SNAP) return null;
  const s = { tick: R.u32(), t: R.f32(), fx: R.f32(), fy: R.f32(), ack: R.u32(), over: !!R.u8() };
  const fx = s.fx, fy = s.fy;
  const np = R.u8();
  s.players = [];
  for (let i = 0; i < np; i++) {
    const p = { id: R.u8(), x: R.f32(), y: R.f32(), aim: R.i16() / 1000 };
    const f = R.u8();
    p.moving = !!(f & 1); p.down = !!(f & 2); p.out = !!(f & 4); p.dashing = !!(f & 8); p.flameOn = f & 16 ? 0.1 : 0; p.muzzle = f & 32 ? 0.05 : 0; p.overT = f & 64 ? 1 : 0; p.inv = f & 128 ? 0.5 : 0;
    p.hp = R.u16(); p.maxHp = R.u16(); p.lvl = R.u8(); p.dashT = R.u8() / 1000; p.recoil = R.u8() / 100;
    p.kills = R.u16(); p.place = R.u8(); p.downT = R.u8(); p.lmx = R.f32(); p.lmy = R.f32();
    s.players.push(p);
  }
  if (R.u8()) {
    s.me = {
      xp: R.f32(), xpNext: R.u16(), charge: R.u8(), dashCd: R.u16() / 100, abOver: R.u16() / 10, abHole: R.u16() / 10, overT: R.u16() / 100,
      combo: R.u16(), comboT: R.u8() / 50, runCoins: R.u16(), curse: R.u8(), gemsRun: R.u8(), bossKills: R.u16(), bestCombo: R.u16(),
      dmgDone: R.f32(), novaCount: R.u16(), eliteKills: R.u16(), coinsBonus: R.u16(), speed: R.f32(),
    };
  }
  const nz = R.u16();
  s.enemies = new Array(nz);
  for (let i = 0; i < nz; i++) {
    const id = R.u16(), x = R.i16() + fx, y = R.i16() + fy, tn = R.u8(), r = R.u8() / 4, ang = R.i8() / 40, hp = R.u8() / 255, f = R.u8();
    s.enemies[i] = { id, x, y, type: ZT_BY_N[tn] || 'walker', r, ang, hpFrac: hp, elite: !!(f & 1), boss: !!(f & 2), cursed: !!(f & 4), burn: f & 8 ? 1 : 0, flash: f & 16 ? 0.08 : 0, dead: false };
  }
  const ng = R.u16();
  s.gems = new Array(ng);
  for (let i = 0; i < ng; i++) { const x = R.i16() + fx, y = R.i16() + fy, k = R.u8(); s.gems[i] = { x, y, v: k === 2 ? 20 : k === 1 ? 4 : 1 }; }
  const nc = R.u8(); s.coins = new Array(nc);
  for (let i = 0; i < nc; i++) { const x = R.i16() + fx, y = R.i16() + fy, h = R.u8(), v = R.u8() ? 2 : 1; s.coins[i] = { x, y, h, v }; }
  const nd = R.u8(); s.drops = new Array(nd);
  for (let i = 0; i < nd; i++) { const t = R.u8(); s.drops[i] = { type: DROP_T[t] || 'heal', x: R.i16() + fx, y: R.i16() + fy }; }
  const nr = R.u8(); s.rockets = new Array(nr);
  for (let i = 0; i < nr; i++) s.rockets[i] = { x: R.i16() + fx, y: R.i16() + fy, vx: R.i16(), vy: R.i16() };
  const nb = R.u8(); s.ebullets = new Array(nb);
  for (let i = 0; i < nb; i++) s.ebullets[i] = { x: R.i16() + fx, y: R.i16() + fy, r: R.u8(), vx: R.i16(), vy: R.i16() };
  const nh = R.u8(); s.holes = new Array(nh);
  for (let i = 0; i < nh; i++) s.holes[i] = { x: R.i16() + fx, y: R.i16() + fy, r: R.u16(), t: R.u8() / 50, life: R.u8() / 50 };
  const nbl = R.u8(); s.blades = new Array(nbl);
  for (let i = 0; i < nbl; i++) s.blades[i] = { x: R.i16() + fx, y: R.i16() + fy };
  const el = R.u32();
  s.events = el ? JSON.parse(dec.decode(R.bytes(el))) : [];
  return s;
}
export { ZT };
