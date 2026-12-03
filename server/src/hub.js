// Hub multijoueur : connexions, salons, matchmaking, boucle de jeu autoritaire.
import { randomBytes, randomUUID } from 'node:crypto';
import { World } from '../../shared/world.js';
import { SIM_DT, MODES, MAPS, SHIPS, PLAYER_COLORS, mapById } from '../../shared/data.js';
import { encodeSnapshot, VIEW_R, PROTOCOL_VERSION } from '../../shared/protocol.js';
import { rateMatch, START_MMR } from '../../shared/rating.js';
import { validName } from './auth.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ABILITIES = new Set(['dash', 'nova', 'over', 'hole']);
const FLAG_RE = /^[a-z]{2}$/;
const GRACE = { coop: 60, versus: 20 };
const num = (v, lim) => { v = +v; return Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0; };

export class Hub {
  constructor({ store, auth, log = console }) {
    this.store = store; this.auth = auth; this.log = log;
    this.conns = new Set(); this.rooms = new Map(); this.queues = { coop: [], versus: [] };
    this.nextConn = 1;
    this.timer = setInterval(() => this.tick(), SIM_DT * 1000);
    this.mmTimer = setInterval(() => this.matchmake(), 1000);
  }
  stop() { clearInterval(this.timer); clearInterval(this.mmTimer); for (const r of this.rooms.values()) r.close('Le serveur redémarre.'); }
  get online() { let n = 0; for (const c of this.conns) if (c.hello) n++; return n; }

  /* ---------- Connexions ---------- */
  attach(ws, ip) {
    const c = { id: this.nextConn++, ws, ip, hello: false, name: 'Survivant', flag: 'fr', ship: 'nova', user: null, room: null, slot: null, queue: null, tokens: 120, last: Date.now(), strikes: 0 };
    this.conns.add(c);
    ws.on('message', (data, isBinary) => this.onMessage(c, data, isBinary));
    ws.on('close', () => this.onClose(c));
    ws.on('error', () => {});
    return c;
  }
  send(c, obj) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(obj)); }
  sendBin(c, buf) { if (c.ws.readyState === 1 && c.ws.bufferedAmount < 2e6) c.ws.send(buf, { binary: true }); }
  err(c, m) { this.send(c, { t: 'err', m }); }
  // Limitation de débit : 60 messages/s en moyenne, rafales jusqu'à 120
  rate(c) {
    const now = Date.now();
    c.tokens = Math.min(120, c.tokens + (now - c.last) * 0.06); c.last = now;
    if (c.tokens < 1) { if (++c.strikes > 200) c.ws.close(4008, 'trop de messages'); return false; }
    c.tokens -= 1; return true;
  }
  async onMessage(c, data, isBinary) {
    if (isBinary || !this.rate(c)) return;
    let m;
    try { m = JSON.parse(data.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    try {
      if (!c.hello && m.t !== 'hello') return;
      switch (m.t) {
        case 'hello': return await this.hello(c, m);
        case 'ping': return this.send(c, { t: 'pong', c: num(m.c, 1e15), s: Date.now() });
        case 'profile': return this.profile(c, m);
        case 'list': return this.send(c, { t: 'rooms', list: this.publicRooms() });
        case 'create': return this.create(c, m);
        case 'join': return this.join(c, String(m.code || '').toUpperCase().slice(0, 6));
        case 'leave': return this.leave(c, true);
        case 'ready': if (c.room && c.slot) { c.slot.ready = !!m.r; c.room.lobbyUpdate(); } return;
        case 'start': if (c.room && c.slot && c.slot.host) c.room.requestStart(c); return;
        case 'queue': return this.queueJoin(c, m.mode);
        case 'unqueue': return this.queueLeave(c, true);
        case 'in': if (c.room && c.slot) c.room.input(c.slot, m); return;
        case 'ab': if (c.room && c.slot && ABILITIES.has(m.a)) c.room.ability(c.slot, m.a); return;
        case 'ch': if (c.room && c.slot) c.room.choose(c.slot, m.i | 0); return;
        case 'rr': if (c.room && c.slot) c.room.reroll(c.slot); return;
        case 'invite': return await this.invite(c, m);
      }
    } catch (e) { this.log.error('[hub]', e); }
  }
  async hello(c, m) {
    if (c.hello) return;
    if (m.v !== PROTOCOL_VERSION) { this.err(c, 'Version du jeu obsolète : recharge la page.'); c.ws.close(4000, 'version'); return; }
    c.hello = true;
    this.profile(c, m);
    if (m.token) {
      const u = await this.auth.userFromToken(m.token);
      if (u) { c.user = u; c.name = u.name; }
    }
    this.send(c, { t: 'welcome', id: c.id, account: c.user ? this.accountView(c.user) : null, online: this.online });
    // Reprise d'une partie après une déconnexion
    if (typeof m.resume === 'string' && m.resume.length === 32) {
      for (const r of this.rooms.values()) {
        const s = r.slotByResume(m.resume);
        if (s && !s.conn) { r.reattach(s, c); return; }
      }
    }
  }
  accountView(u) { return { id: u.id, name: u.name, mmr: u.mmr, matches: u.matches, wins: u.wins, kills: u.kills, bestTime: u.bestTime, bestPlace: u.bestPlace }; }
  profile(c, m) {
    if (!c.user && m.name !== undefined) { const v = validName(m.name); c.name = v.ok ? v.name : 'Survivant ' + (c.id % 1000); }
    if (typeof m.flag === 'string' && FLAG_RE.test(m.flag)) c.flag = m.flag;
    if (typeof m.ship === 'string' && SHIPS.some(s => s.id === m.ship)) c.ship = m.ship;
    if (c.slot && c.room && c.room.state === 'lobby') { c.slot.name = c.name; c.slot.flag = c.flag; c.slot.ship = c.ship; c.room.lobbyUpdate(); }
  }
  /* ---------- Amis et clubs : présence, notifications, invitations ---------- */
  joinable(r) { return !!r && !r.closed && !r.ranked && r.slots.length < r.max && (r.state === 'lobby' || (r.mode === 'coop' && r.state === 'playing')); }
  /** Présence des comptes connectés : uid -> { where: menu | lobby | game, room: code si on peut le rejoindre }. */
  presence() {
    const out = new Map(), rank = { menu: 0, lobby: 1, game: 2 };
    for (const c of this.conns) {
      if (!c.hello || !c.user) continue;
      const r = c.room, where = !r ? 'menu' : r.state === 'playing' || r.state === 'ended' ? 'game' : 'lobby';
      const cur = out.get(c.user.id);
      if (!cur || rank[where] > rank[cur.where]) out.set(c.user.id, { where, room: this.joinable(r) ? r.code : null });
    }
    return out;
  }
  notifyUser(uid, msg) { for (const c of this.conns) if (c.hello && c.user && c.user.id === uid) this.send(c, msg); }
  async invite(c, m) {
    if (!c.user || !this.social) return this.err(c, 'Connecte-toi à ton compte pour inviter.');
    const r = c.room, to = String(m.to || '');
    if (!this.joinable(r)) return this.err(c, 'Crée ou rejoins d\'abord un salon pour inviter.');
    c.invites = c.invites || new Map();
    const now = Date.now();
    if (now - (c.invites.get(to) || 0) < 5000) return;
    if (!(await this.social.canInvite(c.user.id, to))) return this.err(c, 'Tu ne peux inviter que tes amis et les membres de ton club.');
    if (!this.presence().has(to)) return this.err(c, 'Ce joueur n\'est pas connecté.');
    c.invites.set(to, now);
    this.notifyUser(to, { t: 'invited', from: c.user.name, code: r.code, mode: r.mode });
    this.send(c, { t: 'invsent', to });
  }
  onClose(c) {
    this.conns.delete(c);
    this.queueLeave(c, false);
    if (c.room) this.leave(c, false);
  }

  /* ---------- Salons ---------- */
  code() {
    for (let k = 0; k < 50; k++) {
      let s = '';
      const b = randomBytes(5);
      for (let i = 0; i < 5; i++) s += CODE_CHARS[b[i] % CODE_CHARS.length];
      if (!this.rooms.has(s)) return s;
    }
    return randomUUID().slice(0, 5).toUpperCase();
  }
  publicRooms() {
    const out = [];
    for (const r of this.rooms.values()) {
      if (!r.public || r.ranked || r.closed) continue;
      if (r.state !== 'lobby' && !(r.mode === 'coop' && r.state === 'playing')) continue;
      if (r.slots.length >= r.max) continue;
      const host = r.slots.find(s => s.host);
      out.push({ code: r.code, mode: r.mode, map: r.map, n: r.slots.length, max: r.max, host: host ? host.name : '?', state: r.state });
    }
    return out.slice(0, 30);
  }
  create(c, m) {
    if (c.room) this.leave(c, true);
    this.queueLeave(c, false);
    const mode = m.mode === 'versus' ? 'versus' : 'coop';
    const map = MAPS.some(x => x.id === m.map) ? m.map : 'prairie';
    const r = new Room(this, { code: this.code(), mode, map, public: m.public !== false, ranked: false, quick: false });
    this.rooms.set(r.code, r);
    r.add(c, true);
  }
  join(c, code) {
    const r = this.rooms.get(code);
    if (!r || r.closed) return this.err(c, 'Salon introuvable. Vérifie le code.');
    if (c.room === r) return;
    if (r.ranked) return this.err(c, 'Ce salon est une partie classée privée.');
    if (r.slots.length >= r.max) return this.err(c, 'Ce salon est complet.');
    if (r.state !== 'lobby' && !(r.mode === 'coop' && r.state === 'playing')) return this.err(c, 'La partie a déjà commencé.');
    if (c.room) this.leave(c, true);
    this.queueLeave(c, false);
    r.add(c, false);
  }
  leave(c, voluntary) {
    const r = c.room;
    if (!r) return;
    r.remove(c, voluntary);
    if (voluntary) this.send(c, { t: 'left' });
  }
  closeRoom(r) { this.rooms.delete(r.code); }

  /* ---------- Matchmaking ---------- */
  queueJoin(c, mode) {
    mode = mode === 'versus' ? 'versus' : 'coop';
    if (mode === 'versus' && !c.user) return this.err(c, 'Connecte-toi à ton compte pour jouer en classé.');
    if (c.room) this.leave(c, true);
    this.queueLeave(c, false);
    // Coop rapide : rejoindre d'abord une partie en cours qui a de la place
    if (mode === 'coop') {
      for (const r of this.rooms.values()) if (r.quick && r.mode === 'coop' && !r.closed && r.state === 'playing' && r.slots.length < r.max) { r.add(c, false); return; }
    }
    c.queue = { mode, since: Date.now(), mmr: c.user ? c.user.mmr : START_MMR };
    this.queues[mode].push(c);
    this.queueInfo(mode);
  }
  queueLeave(c, notify) {
    if (!c.queue) return;
    const q = this.queues[c.queue.mode], i = q.indexOf(c);
    if (i >= 0) q.splice(i, 1);
    const mode = c.queue.mode;
    c.queue = null;
    if (notify) this.send(c, { t: 'queue', mode: null });
    this.queueInfo(mode);
  }
  queueInfo(mode) { for (const c of this.queues[mode]) this.send(c, { t: 'queue', mode, size: this.queues[mode].length, since: c.queue.since }); }
  matchmake() {
    const now = Date.now();
    // Classé : groupes de joueurs de niveau proche ; la fenêtre s'élargit avec l'attente
    const vq = this.queues.versus.filter(c => c.ws.readyState === 1).sort((a, b) => a.queue.since - b.queue.since);
    const used = new Set();
    for (const c of vq) {
      if (used.has(c)) continue;
      const wait = (now - c.queue.since) / 1000, win = Math.min(600, 120 + wait * 25);
      const group = vq.filter(o => !used.has(o) && Math.abs(o.queue.mmr - c.queue.mmr) <= win).slice(0, 8);
      if (group.length >= 8 || (group.length >= 2 && (wait >= 12 || group.length >= 4))) {
        for (const o of group) { used.add(o); this.queueLeave(o, false); }
        const r = new Room(this, { code: this.code(), mode: 'versus', map: MAPS[Math.floor(Math.random() * 3)].id, public: false, ranked: true, quick: true });
        this.rooms.set(r.code, r);
        for (const o of group) r.add(o, false);
        r.beginCountdown(5);
      }
    }
    // Coop rapide : jusqu'à 4 ; seul au bout de 40 s (d'autres pourront rejoindre en cours de partie)
    const cq = this.queues.coop.filter(c => c.ws.readyState === 1).sort((a, b) => a.queue.since - b.queue.since);
    if (cq.length) {
      const wait = (now - cq[0].queue.since) / 1000;
      if (cq.length >= 4 || (cq.length >= 2 && wait >= 8) || wait >= 40) {
        const group = cq.slice(0, 4);
        for (const o of group) this.queueLeave(o, false);
        const r = new Room(this, { code: this.code(), mode: 'coop', map: 'prairie', public: true, ranked: false, quick: true });
        this.rooms.set(r.code, r);
        for (const o of group) r.add(o, false);
        r.beginCountdown(3);
      }
    }
    for (const m of ['coop', 'versus']) if (this.queues[m].length) this.queueInfo(m);
  }
  tick() {
    for (const r of this.rooms.values()) {
      try { r.tick(SIM_DT); } catch (e) { this.log.error('[room ' + r.code + ']', e); r.close('Erreur du serveur : la partie a été arrêtée.'); }
    }
  }

  /* ---------- Fin de partie classée ---------- */
  async recordRanked(r, results) {
    const ps = [];
    for (const p of results.players) if (p.uid) {
      const u = await this.store.userById(p.uid);
      if (u) ps.push({ id: p.uid, mmr: u.mmr, place: p.place, games: u.matches, u, p });
    }
    const deltas = rateMatch(ps);
    const match = { id: randomUUID(), at: Date.now(), map: r.map, mode: 'versus', players: [] };
    for (const x of ps) {
      const d = deltas.get(x.id) || 0, u = x.u;
      const patch = { mmr: Math.max(0, u.mmr + d), matches: u.matches + 1, wins: u.wins + (x.place === 1 ? 1 : 0), kills: u.kills + x.p.kills,
        bestTime: Math.max(u.bestTime || 0, results.time), bestPlace: u.bestPlace ? Math.min(u.bestPlace, x.place) : x.place };
      await this.store.updateUser(u.id, patch);
      Object.assign(u, patch);
      x.p.delta = d; x.p.mmr = patch.mmr;
      match.players.push({ uid: u.id, name: u.name, place: x.place, kills: x.p.kills, time: results.time, delta: d });
      for (const c of this.conns) if (c.user && c.user.id === u.id) { c.user = u; this.send(c, { t: 'account', account: this.accountView(u) }); }
    }
    await this.store.addMatch(match);
  }
}

class Room {
  constructor(hub, o) {
    this.hub = hub; this.code = o.code; this.mode = o.mode; this.map = o.map; this.public = o.public; this.ranked = o.ranked; this.quick = o.quick;
    this.max = MODES[this.mode].maxPlayers;
    this.slots = []; this.state = 'lobby'; this.world = null; this.countdown = 0; this.closed = false; this.nextPid = 0;
    this.created = Date.now();
  }
  slotByResume(t) { return this.slots.find(s => s.resume === t); }
  add(c, host) {
    const used = new Set(this.slots.map(s => s.color));
    const s = {
      pid: this.nextPid++, conn: c, name: c.name, flag: c.flag, ship: c.ship, user: c.user, mmr: c.user ? c.user.mmr : null,
      host: host || !this.slots.length, ready: false, color: PLAYER_COLORS.find(col => !used.has(col)) || PLAYER_COLORS[0],
      resume: randomBytes(16).toString('hex'), seq: 0, inp: { mx: 0, my: 0, ax: 0, ay: 0, aim: false }, leftAt: 0, selfKey: '', kitKey: '',
    };
    this.slots.push(s);
    c.room = this; c.slot = s;
    if (this.state === 'playing') {
      // Arrivée en cours de partie (coop)
      this.world.addPlayer({ id: s.pid, ship: s.ship, name: s.name, color: s.color });
      this.sendStart(s);
      this.hub.send(c, { t: 'toast', m: 'Tu rejoins la partie en cours.' });
      this.broadcast({ t: 'toast', m: s.name + ' rejoint la partie.' }, s);
    } else this.lobbyUpdate();
  }
  remove(c, voluntary) {
    const s = c.slot;
    c.room = null; c.slot = null;
    if (!s) return;
    if (this.state === 'playing' && !voluntary) {
      // Déconnexion : on garde la place un moment pour permettre la reconnexion
      s.conn = null; s.leftAt = Date.now(); s.inp = { mx: 0, my: 0, ax: 0, ay: 0, aim: false };
      const p = this.world.player(s.pid);
      if (p) { p.connected = false; p.inv = Math.max(p.inv, 5); }
      this.broadcast({ t: 'toast', m: s.name + ' a perdu la connexion…' });
      return;
    }
    this.slots.splice(this.slots.indexOf(s), 1);
    if (this.state === 'playing' && this.world) { this.world.removePlayer(s.pid); this.broadcast({ t: 'toast', m: s.name + ' a quitté la partie.' }); }
    if (s.host && this.slots.length) this.slots[0].host = true;
    if (!this.slots.some(x => x.conn)) { this.close(); return; }
    if (this.state !== 'playing') {
      if (this.state === 'countdown' && this.ranked && this.slots.length < 2) { this.state = 'lobby'; this.close('Pas assez de joueurs : retour à la recherche.'); return; }
      this.lobbyUpdate();
    }
  }
  reattach(s, c) {
    s.conn = c; s.leftAt = 0; s.name = c.user ? c.user.name : s.name;
    c.room = this; c.slot = s;
    const p = this.world && this.world.player(s.pid);
    if (p) p.connected = true;
    this.sendStart(s);
    this.broadcast({ t: 'toast', m: s.name + ' est de retour.' }, s);
  }
  view() {
    return {
      code: this.code, mode: this.mode, map: this.map, public: this.public, ranked: this.ranked, max: this.max, state: this.state,
      countdown: this.state === 'countdown' ? Math.max(0, this.countdown) : 0,
      players: this.slots.map(s => ({ id: s.pid, name: s.name, flag: s.flag, ship: s.ship, color: s.color, host: s.host, ready: s.ready, mmr: this.ranked ? s.mmr : null, connected: !!s.conn })),
    };
  }
  lobbyUpdate() { const v = this.view(); for (const s of this.slots) if (s.conn) this.hub.send(s.conn, { t: 'room', room: v, you: s.pid }); }
  broadcast(obj, except) { for (const s of this.slots) if (s.conn && s !== except) this.hub.send(s.conn, obj); }
  requestStart(c) {
    if (this.state !== 'lobby') return;
    if (this.mode === 'versus' && this.slots.length < 2) return this.hub.err(c, 'Il faut au moins 2 joueurs.');
    if (!this.slots.every(s => s.ready || s.host)) return this.hub.err(c, 'Tout le monde n\'est pas prêt.');
    this.beginCountdown(3);
  }
  beginCountdown(sec) { this.state = 'countdown'; this.countdown = sec; this.lobbyUpdate(); }
  begin() {
    this.state = 'playing';
    const n = this.slots.length;
    this.world = new World({
      mode: this.mode, map: this.map, seed: (Math.random() * 2 ** 31) | 0, online: true, spawnR: 760,
      players: this.slots.map((s, i) => ({ id: s.pid, ship: s.ship, name: s.name, color: s.color, slot: i, total: n })),
    });
    this.startedAt = Date.now();
    for (const s of this.slots) if (s.conn) this.sendStart(s);
  }
  roster() { return this.world.players.map(p => { const s = this.slots.find(x => x.pid === p.id); return { id: p.id, name: p.name, ship: p.ship, color: p.color, flag: s ? s.flag : 'fr', up: p.up, evo: p.evo, maxHp: p.maxHp }; }); }
  sendStart(s) {
    s.selfKey = ''; s.kitKey = '';
    this.hub.send(s.conn, { t: 'start', mode: this.mode, map: this.map, ranked: this.ranked, quick: this.quick, code: this.code, you: s.pid, resume: s.resume, roster: this.roster(), arena: this.world.arena });
  }
  input(s, m) {
    const seq = m.s >>> 0;
    if (seq <= s.seq && s.seq - seq < 1e6) return;
    s.seq = seq;
    s.inp = { mx: num(m.mx, 1), my: num(m.my, 1), ax: num(m.ax, 1e4), ay: num(m.ay, 1e4), aim: !!m.aim };
  }
  ability(s, a) { if (this.state === 'playing') this.world.ability(s.pid, a); }
  choose(s, i) { if (this.state === 'playing') this.world.choose(s.pid, i); }
  reroll(s) { if (this.state === 'playing') this.world.reroll(s.pid); }
  tick(dt) {
    if (this.closed) return;
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      if (Math.ceil(this.countdown) !== before) this.lobbyUpdate();
      if (this.countdown <= 0) this.begin();
      return;
    }
    if (this.state === 'lobby') { if (Date.now() - this.created > 3 * 3600e3) this.close('Salon fermé (inactif).'); return; }
    if (this.state !== 'playing') return;
    const w = this.world, now = Date.now();
    // Joueurs déconnectés trop longtemps
    for (const s of this.slots.slice()) if (!s.conn && s.leftAt && now - s.leftAt > GRACE[this.mode] * 1000) {
      this.slots.splice(this.slots.indexOf(s), 1);
      w.removePlayer(s.pid);
    }
    if (!this.slots.some(s => s.conn)) { this.close(); return; }
    for (const s of this.slots) w.setInput(s.pid, s.inp);
    w.step(dt);
    const events = w.events; w.events = [];
    this.pending = (this.pending || []).concat(events);
    // Instantanés à 15 Hz
    if (w.tick % 2 === 0 || w.over) {
      const ev = this.pending; this.pending = [];
      for (const s of this.slots) {
        if (!s.conn) continue;
        const p = w.player(s.pid);
        let focus = p && !p.out ? p : null;
        if (!focus) focus = w.players.find(q => !q.out) || { x: w.cx, y: w.cy };
        const mine = ev.filter(e => this.relevant(e, s.pid, focus));
        this.hub.sendBin(s.conn, encodeSnapshot(w, p, s.seq, mine, focus));
        // Améliorations et choix du joueur (seulement quand ils changent)
        if (p) {
          const self = { up: p.up, evo: p.evo, opts: p.opts, rerolls: p.rerolls, chest: p.optsFromChest };
          const key = JSON.stringify(self);
          if (key !== s.selfKey) { s.selfKey = key; this.hub.send(s.conn, { t: 'self', ...self }); }
        }
      }
      // Équipement visible des autres joueurs
      const kit = JSON.stringify(w.players.map(p => [p.id, p.up, p.evo, p.maxHp]));
      if (kit !== this.kitKey) { this.kitKey = kit; this.broadcast({ t: 'roster', roster: this.roster() }); }
    }
    if (w.over) this.end();
  }
  relevant(e, pid, focus) {
    switch (e.e) {
      case 'hit': return e.pid === pid || e.crit && Math.abs(e.x - focus.x) < VIEW_R && Math.abs(e.y - focus.y) < VIEW_R;
      case 'gem': case 'coin': case 'deny': case 'chosen': case 'combo': case 'multi': case 'lvl': case 'levelup': case 'evo': case 'heal': return e.pid === pid;
      case 'horde': case 'boss': case 'blood': case 'banner': case 'over': case 'dead': case 'curse': case 'down': case 'up': return true;
    }
    if (e.x !== undefined) return Math.abs(e.x - focus.x) < VIEW_R && Math.abs(e.y - focus.y) < VIEW_R;
    if (e.x0 !== undefined) return Math.abs(e.x0 - focus.x) < VIEW_R && Math.abs(e.y0 - focus.y) < VIEW_R;
    return e.pid === pid;
  }
  async end() {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    const w = this.world;
    const results = {
      mode: this.mode, ranked: this.ranked, quick: this.quick, time: w.t, map: this.map,
      players: w.players.map(p => {
        const s = this.slots.find(x => x.pid === p.id);
        return { id: p.id, uid: s && s.user ? s.user.id : null, name: p.name, flag: s ? s.flag : 'fr', color: p.color, place: this.mode === 'versus' ? p.place || 1 : 0, kills: p.kills, lvl: p.lvl, dmg: Math.round(p.dmgDone), coins: w.earnings(p) };
      }),
    };
    if (this.ranked) { try { await this.hub.recordRanked(this, results); } catch (e) { this.hub.log.error('[classement]', e); } }
    for (const s of this.slots) {
      if (!s.conn) continue;
      const me = results.players.find(p => p.id === s.pid);
      // Les uid ne sont jamais envoyés aux autres joueurs
      this.hub.send(s.conn, { t: 'end', results: { ...results, players: results.players.map(({ uid, ...rest }) => rest) }, coins: me ? Math.round(me.coins * (this.mode === 'versus' ? 0.6 : 0.8)) : 0 });
    }
    // Salon privé : retour au salon ; partie trouvée par matchmaking : fermeture
    if (this.quick) { for (const s of this.slots) if (s.conn) { s.conn.room = null; s.conn.slot = null; } this.closed = true; this.hub.closeRoom(this); return; }
    this.world = null; this.state = 'lobby';
    this.slots = this.slots.filter(s => s.conn);
    for (const s of this.slots) s.ready = false;
    if (this.slots.length && !this.slots.some(s => s.host)) this.slots[0].host = true;
    setTimeout(() => this.lobbyUpdate(), 500);
  }
  close(msg) {
    if (this.closed) return;
    this.closed = true;
    for (const s of this.slots) if (s.conn) { if (msg) this.hub.err(s.conn, msg); this.hub.send(s.conn, { t: 'left' }); s.conn.room = null; s.conn.slot = null; }
    this.hub.closeRoom(this);
  }
}
export { Room, mapById };
