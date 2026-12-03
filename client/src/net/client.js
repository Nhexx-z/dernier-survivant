// Client réseau : connexion WebSocket, salons, matchmaking, comptes, et session de jeu en ligne.
import { decodeSnapshot, PROTOCOL_VERSION } from '../../../shared/protocol.js';
import { mapById, SIM_DT, ZT } from '../../../shared/data.js';
import { PropField } from '../../../shared/obstacles.js';
import { persist, grantAccountXp } from '../game/save.js';

import { SERVER, STATIC_ONLY } from './config.js';
const TOKEN_KEY = 'ds-token', RESUME_KEY = 'ds-resume';
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* rien */ } } };

export class NetClient {
  constructor(app) {
    this.app = app;
    this.status = 'off'; this.ws = null; this.account = null; this.online = 0;
    this.token = store.get(TOKEN_KEY); this.room = null; this.rooms = []; this.queue = null; this.myId = null;
    this.waiters = []; this.retry = 0; this.rtt = 0; this.pingT = 0; this.inT = 0; this.session = null;
    this.wantReconnect = false; this.fails = 0; this.social = null;
    if (STATIC_ONLY) this.status = 'unavailable';
    else if (this.token) this.fetchMe();
  }
  base() { return SERVER || location.origin; }
  async api(path, method = 'GET', body) {
    if (STATIC_ONLY) return { ok: false, error: 'Le serveur multijoueur n\'est pas encore en ligne sur cette version du site.' };
    try {
      const r = await fetch(this.base() + path, { method, headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, ...j } : { ok: false, status: r.status, error: j.error || 'Erreur ' + r.status };
    } catch (e) { return { ok: false, error: 'Serveur injoignable. Vérifie ta connexion.' }; }
  }
  async fetchMe() {
    const r = await this.api('/api/me');
    if (r.ok) { this.account = r.user; this.refreshUi(); this.connect(); this.friends(); }
    else if (r.status === 401) { this.token = null; store.set(TOKEN_KEY, null); }
  }
  async register(name, pass) { return this.authDone(await this.api('/api/register', 'POST', { name, pass })); }
  async login(name, pass) { return this.authDone(await this.api('/api/login', 'POST', { name, pass })); }
  authDone(r) {
    if (!r.ok) return r;
    this.token = r.token; store.set(TOKEN_KEY, r.token);
    this.account = r.user;
    this.reconnect();
    this.friends();
    return r;
  }
  async logout() { await this.api('/api/logout', 'POST'); this.token = null; store.set(TOKEN_KEY, null); this.account = null; this.social = null; this.reconnect(); }
  /* ---------- Amis et clubs (compte en ligne) ---------- */
  async friends() {
    const r = await this.api('/api/friends');
    if (r.ok) { this.social = { incoming: r.incoming.length }; if (this.app.overlay === 'home' && this.app.menus) this.app.menus.refreshHome(); }
    return r;
  }
  friendAdd(name) { return this.api('/api/friends/add', 'POST', { name }); }
  friendAccept(id) { return this.api('/api/friends/accept', 'POST', { id }); }
  friendRemove(id) { return this.api('/api/friends/remove', 'POST', { id }); }
  club() { return this.api('/api/club'); }
  clubs(q) { return this.api('/api/clubs?q=' + encodeURIComponent(q || '')); }
  clubCreate(name, desc) { return this.api('/api/club/create', 'POST', { name, desc }); }
  clubJoin(id) { return this.api('/api/club/join', 'POST', { id }); }
  clubLeave() { return this.api('/api/club/leave', 'POST'); }
  clubKick(id) { return this.api('/api/club/kick', 'POST', { id }); }
  invite(uid) { this.whenOnline(() => this.send({ t: 'invite', to: uid })); }
  async history() { const r = await this.api('/api/history'); return r.ok ? r.matches : []; }
  reconnect() { if (this.ws) { this.wantReconnect = true; this.ws.close(); } else this.connect(true); }

  /* ---------- WebSocket ---------- */
  connect(force) {
    if (STATIC_ONLY) { this.status = 'unavailable'; return; }
    if (this.status === 'connecting' || this.status === 'online') return;
    if (!force && this.retryAt && performance.now() < this.retryAt) return;
    this.status = 'connecting'; this.refreshUi();
    let ws;
    try { ws = new WebSocket(this.base().replace(/^http/, 'ws') + '/ws'); } catch (e) { this.status = 'error'; this.refreshUi(); return; }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      const s = this.app.save;
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: s.name, flag: s.flag, ship: s.ship, token: this.token || undefined, resume: this.session ? store.get(RESUME_KEY) || undefined : undefined }));
    };
    ws.onmessage = e => this.onMessage(e.data);
    ws.onclose = () => {
      const wasOnline = this.status === 'online';
      this.ws = null; this.status = 'off'; this.room = null; this.queue = null;
      if (this.wantReconnect) { this.wantReconnect = false; this.connect(true); return; }
      // Reconnexion automatique pendant une partie en ligne (le serveur garde la place 20 à 60 s)
      if (this.session && !this.session.ended) {
        this.retry++;
        this.app.menus.toast('Connexion perdue… tentative de reconnexion', 'wifi-off', 'bad');
        setTimeout(() => this.connect(true), Math.min(5000, 500 * this.retry));
      } else this.retryAt = performance.now() + (wasOnline ? 3000 : Math.min(30000, 2000 * ++this.fails));
      this.refreshUi();
    };
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  whenOnline(fn) { if (STATIC_ONLY) return; if (this.status === 'online') fn(); else { this.waiters.push(fn); this.connect(true); } }
  refreshUi() {
    const a = this.app, ov = a.overlay;
    if (!a.menus) return;
    if (ov === 'pMulti') a.menus.renderMulti();
    else if (ov === 'pLobby') a.menus.renderLobby();
    else if (ov === 'pAccount') a.menus.renderAccount();
    else if (ov === 'pFriends' || ov === 'pClub') a.menus.refreshSocial();
    if (ov === 'home') a.menus.refreshHome();
  }
  onMessage(data) {
    if (data instanceof ArrayBuffer) { if (this.session) this.session.onSnapshot(decodeSnapshot(data)); return; }
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    const a = this.app, M = a.menus;
    switch (m.t) {
      case 'welcome':
        this.status = 'online'; this.retry = 0; this.fails = 0; this.online = m.online;
        if (m.account) this.account = m.account;
        this.refreshUi();
        for (const f of this.waiters.splice(0)) f();
        break;
      case 'err': M.toast(m.m, 'triangle-alert', 'bad'); a.audio.play('deny'); break;
      case 'toast': M.toast(m.m, 'info', 'info'); break;
      case 'rooms': this.rooms = m.list; if (a.overlay === 'pMulti') M.renderMulti(); break;
      case 'room':
        this.room = m.room; this.myId = m.you; this.queue = null;
        if (!a.session || a.session.ended) { if (a.overlay !== 'pLobby') M.open('pLobby'); else M.renderLobby(); }
        break;
      case 'queue':
        this.queue = m.mode ? { mode: m.mode, size: m.size, since: Date.now() - Math.max(0, Date.now() - m.since) } : null;
        if (a.overlay === 'pMulti') M.renderMulti();
        break;
      case 'left': this.room = null; if (a.overlay === 'pLobby') M.open('pMulti'); break;
      case 'account': this.account = m.account; break;
      case 'start': {
        store.set(RESUME_KEY, m.resume);
        if (this.session && !this.session.ended && this.session.code === m.code) { this.session.resync(m); M.toast('Reconnecté !', 'wifi', 'ok'); break; }
        this.session = new NetSession(this, m);
        this.room = null;
        a.startOnline(this.session);
        break;
      }
      case 'self': if (this.session) this.session.onSelf(m); break;
      case 'roster': if (this.session) this.session.onRoster(m.roster); break;
      case 'end': if (this.session) { this.session.ended = true; store.set(RESUME_KEY, null); a.onOnlineEnd(m.results, m.coins); } break;
      case 'pong': this.rtt = performance.now() - m.c; break;
      case 'social':
        this.friends();
        if (a.overlay === 'pFriends' && m.what === 'friends') M.renderFriends();
        else if (a.overlay === 'pClub' && m.what === 'club') M.renderClub();
        break;
      case 'invited': {
        const mode = m.mode === 'versus' ? 'affrontement' : 'coop';
        M.toast(`${m.from} t'invite en ${mode}`, 'mail', 'info', { label: 'Rejoindre', fn: () => this.acceptInvite(String(m.code || '').slice(0, 6)) });
        a.audio.play('mission');
        break;
      }
      case 'invsent': M.toast('Invitation envoyée', 'send', 'ok'); break;
    }
  }
  acceptInvite(code) {
    const a = this.app;
    if (a.session && !a.session.ended) { a.menus.toast('Termine ta partie avant de rejoindre.', 'info', 'info'); return; }
    this.whenOnline(() => this.joinRoom(code));
  }
  update(dt) {
    if (STATIC_ONLY) return;
    // Connexion gardée ouverte avec un compte (présence pour les amis, invitations) ou sur l'écran multijoueur
    if (this.status !== 'online') { if ((this.app.overlay === 'pMulti' || this.account) && this.status === 'off') this.connect(); return; }
    this.pingT -= dt;
    if (this.pingT <= 0) { this.pingT = 3; this.send({ t: 'ping', c: performance.now() }); }
    if (this.queue) { const el = document.getElementById('qTime'); if (el) { const s = Math.floor((Date.now() - this.queue.since) / 1000); el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); } }
  }
  updateProfile() { const s = this.app.save; this.send({ t: 'profile', name: s.name, flag: s.flag, ship: s.ship }); }
  listRooms() { this.send({ t: 'list' }); }
  queueJoin(mode) { this.whenOnline(() => { this.updateProfile(); this.send({ t: 'queue', mode }); }); }
  queueLeave() { this.send({ t: 'unqueue' }); this.queue = null; this.refreshUi(); }
  createRoom(o) { this.updateProfile(); this.send({ t: 'create', ...o }); }
  joinRoom(code) { this.updateProfile(); this.send({ t: 'join', code }); }
  leaveRoom() { this.send({ t: 'leave' }); this.room = null; store.set(RESUME_KEY, null); }
  setReady(r) { this.send({ t: 'ready', r }); }
  startRoom() { this.send({ t: 'start' }); }
  ability(a) { this.send({ t: 'ab', a }); if (this.session) this.session.localAbility(a); }
  choose(i) { this.send({ t: 'ch', i }); if (this.session) this.session.choiceSent(); }
  reroll() { this.send({ t: 'rr' }); }
}

/* ---------- Partie en ligne ---------- */
// Affichage : les autres entités sont montrées ~130 ms dans le passé et interpolées entre deux instantanés ;
// ton survivant est prédit localement (réponse immédiate aux touches) puis corrigé en douceur.
const DELAY_TICKS = 4;
export class NetSession {
  constructor(net, m) {
    this.netc = net; this.net = true; this.ended = false; this.code = m.code;
    this.me = m.you; this.mode = m.mode; this.ranked = m.ranked; this.quick = m.quick;
    this.props = new PropField(m.map, 150);
    this.snaps = []; this.renderTick = -1; this.evq = [];
    this.seq = 0; this.hist = []; this.sendT = 0; this.pred = null; this.err = { x: 0, y: 0 };
    this.walks = new Map(); this.self = { up: {}, evo: {}, opts: null, rerolls: 0, chest: false };
    this.roster = new Map();
    this.view = {
      net: true, mode: m.mode, map: mapById(m.map), t: 0, arena: m.arena || 0, cx: 0, cy: 0, over: false,
      players: [], enemies: [], bullets: [], flames: [], rockets: [], ebullets: [], gems: [], coins: [], drops: [], holes: [], blades: [],
      playerById: id => this.view.players.find(p => p.id === id) || null,
    };
    this.onRoster(m.roster);
  }
  get over() { return false; }
  resync(m) { this.snaps = []; this.renderTick = -1; this.pred = null; this.onRoster(m.roster); }
  onRoster(list) { for (const r of list) this.roster.set(r.id, r); }
  onSelf(m) { this.self = m; this.choicePending = false; }
  choiceSent() { this.choicePending = true; }
  localAbility(a) { if (a === 'dash') this.dashLocal = 0.3; }
  onSnapshot(s) {
    if (!s) return;
    this.snaps.push(s);
    if (this.snaps.length > 30) this.snaps.shift();
    if (s.events.length) this.evq.push({ tick: s.tick, events: s.events });
    if (this.renderTick < 0) this.renderTick = s.tick - DELAY_TICKS;
    if (s.me) this.lastMe = s.me;
    // Réconciliation : position serveur + entrées pas encore traitées
    const sp = s.players.find(p => p.id === this.me);
    if (sp) {
      while (this.hist.length && this.hist[0].seq <= s.ack) this.hist.shift();
      if (sp.down || sp.out || sp.dashing || this.dashLocal > 0) { this.pred = { x: sp.x, y: sp.y }; this.err.x = this.err.y = 0; this.hist.length = 0; return; }
      let x = sp.x, y = sp.y;
      const sp2 = (s.me && s.me.speed) || 210, tmp = [0, 0];
      for (const h of this.hist) {
        x += h.mx * sp2 * SIM_DT; y += h.my * sp2 * SIM_DT;
        this.props.collide(x, y, 14, tmp); x = tmp[0]; y = tmp[1];
      }
      if (this.view.arena) { const d = Math.hypot(x, y), lim = this.view.arena - 14; if (d > lim) { x *= lim / d; y *= lim / d; } }
      if (!this.pred) this.pred = { x, y };
      else {
        const ex = x - this.pred.x, ey = y - this.pred.y;
        if (Math.hypot(ex, ey) > 140) { this.pred.x = x; this.pred.y = y; this.err.x = this.err.y = 0; }
        else { this.err.x = ex; this.err.y = ey; }
      }
    }
  }
  update(dt, inputs) {
    const N = this.netc, inp = inputs.get(this.me) || { mx: 0, my: 0, ax: 0, ay: 0, aim: false };
    const events = [];
    if (this.dashLocal > 0) this.dashLocal -= dt;
    if (this.hurtT > 0) this.hurtT -= dt;
    // Entrées envoyées à 30 Hz
    this.sendT += dt;
    if (this.sendT >= SIM_DT) {
      this.sendT = Math.min(this.sendT - SIM_DT, SIM_DT);
      this.seq++;
      N.send({ t: 'in', s: this.seq, mx: +inp.mx.toFixed(3), my: +inp.my.toFixed(3), ax: +inp.ax.toFixed(1), ay: +inp.ay.toFixed(1), aim: inp.aim });
      this.hist.push({ seq: this.seq, mx: inp.mx, my: inp.my });
      if (this.hist.length > 90) this.hist.shift();
    }
    if (!this.snaps.length) return events;
    // Horloge d'interpolation
    const latest = this.snaps[this.snaps.length - 1].tick;
    this.renderTick += dt / SIM_DT;
    if (latest - this.renderTick > DELAY_TICKS * 3) this.renderTick = latest - DELAY_TICKS;
    else if (this.renderTick > latest) this.renderTick = latest;
    let a = this.snaps[0], b = this.snaps[0];
    for (let i = this.snaps.length - 1; i >= 0; i--) if (this.snaps[i].tick <= this.renderTick) { a = this.snaps[i]; b = this.snaps[i + 1] || a; break; }
    const k = b.tick > a.tick ? Math.min(1, Math.max(0, (this.renderTick - a.tick) / (b.tick - a.tick))) : 1;
    while (this.evq.length && this.evq[0].tick <= this.renderTick) for (const e of this.evq.shift().events) events.push(e);
    this.build(a, b, k, dt, inp);
    return events;
  }
  build(a, b, k, dt, inp) {
    const V = this.view, L = (p, q) => p + (q - p) * k;
    V.t = L(a.t, b.t);
    // Joueurs
    const players = [];
    for (const pb of b.players) {
      const pa = a.players.find(x => x.id === pb.id) || pb;
      const r = this.roster.get(pb.id) || {};
      const p = Object.assign({}, pb, { x: L(pa.x, pb.x), y: L(pa.y, pb.y), aim: pa.aim + angD(pa.aim, pb.aim) * k, name: r.name || 'Survivant', ship: r.ship || 'nova', color: r.color, flag: r.flag, up: r.up || {}, evo: r.evo || {}, perm: {} });
      if (pb.id === this.me) this.mine(p, b, dt, inp);
      players.push(p);
    }
    V.players = players;
    // Zombies : interpolés par identifiant ; la démarche est calculée côté client
    const prev = new Map();
    for (const e of a.enemies) prev.set(e.id, e);
    const walks = this.walks, nw = new Map();
    V.enemies = b.enemies.map(eb => {
      const ea = prev.get(eb.id) || eb;
      const x = L(ea.x, eb.x), y = L(ea.y, eb.y);
      const w0 = walks.get(eb.id);
      let walk = w0 ? w0.walk : (eb.id % 7);
      if (w0) walk += Math.hypot(x - w0.x, y - w0.y) / (eb.r * 1.1);
      nw.set(eb.id, { walk, x, y });
      return { id: eb.id, type: eb.type, x, y, r: eb.r, ang: ea.ang + angD(ea.ang, eb.ang) * k, walk, flash: eb.flash, burn: eb.burn, elite: eb.elite, boss: eb.boss, cursed: eb.cursed, hpFrac: eb.hpFrac, dead: false };
    });
    this.walks = nw;
    const ageS = (this.renderTick - b.tick) * SIM_DT;
    V.gems = b.gems; V.coins = b.coins; V.drops = b.drops.map(d => ({ ...d, t: V.t })); V.blades = b.blades;
    V.rockets = b.rockets.map(r => ({ x: r.x + r.vx * ageS, y: r.y + r.vy * ageS, vx: r.vx, vy: r.vy }));
    V.ebullets = b.ebullets.map(e => ({ x: e.x + e.vx * ageS, y: e.y + e.vy * ageS, r: e.r }));
    V.holes = b.holes;
    let cx = 0, cy = 0, n = 0;
    for (const p of players) if (!p.out && !p.down) { cx += p.x; cy += p.y; n++; }
    if (n) { V.cx = cx / n; V.cy = cy / n; }
    V.over = b.over;
  }
  // Ton survivant : position prédite + infos du HUD
  mine(p, b, dt, inp) {
    const me = this.lastMe || {};
    Object.assign(p, me, { opts: this.choicePending ? null : this.self.opts, rerolls: this.self.rerolls, optsFromChest: this.self.chest, up: this.self.up || p.up, evo: this.self.evo || p.evo, xpNext: me.xpNext || 10 });
    p.hurtT = this.hurtT || 0;
    if (this.pred && !p.down && !p.out && !p.dashing && !(this.dashLocal > 0)) {
      const sp = me.speed || 210;
      this.pred.x += inp.mx * sp * dt; this.pred.y += inp.my * sp * dt;
      const tmp = this.props.collide(this.pred.x, this.pred.y, 14, [0, 0]); this.pred.x = tmp[0]; this.pred.y = tmp[1];
      if (this.view.arena) { const d = Math.hypot(this.pred.x, this.pred.y), lim = this.view.arena - 14; if (d > lim) { this.pred.x *= lim / d; this.pred.y *= lim / d; } }
      // Correction douce de l'écart avec le serveur
      const c = Math.min(1, dt * 10);
      this.pred.x += this.err.x * c; this.pred.y += this.err.y * c; this.err.x *= 1 - c; this.err.y *= 1 - c;
      p.x = this.pred.x; p.y = this.pred.y;
      p.moving = inp.mx !== 0 || inp.my !== 0;
      if (p.moving) { const l = Math.hypot(inp.mx, inp.my); p.lmx = inp.mx / l; p.lmy = inp.my / l; }
    } else if (!this.pred) this.pred = { x: p.x, y: p.y };
    else { this.pred.x = p.x; this.pred.y = p.y; }
  }
  needsChoice() { return null; }
  ability() { return true; }
  lerpIn() {} lerpOut() {}
}
function angD(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
export { persist, grantAccountXp, ZT };
