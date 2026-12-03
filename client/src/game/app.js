// Application : chargement, boucle principale, caméra, vitrine du menu, parties locales et en ligne.
import * as THREE from 'three';
import { Core } from '../render/core.js';
import { Ground } from '../render/ground.js';
import { Nature, Grass } from '../render/nature.js';
import { Flora } from '../render/flora.js';
import { Motes } from '../render/motes.js';
import { Props, preloadProps } from '../render/props.js';
import { Zombies, preloadZombies } from '../render/zombies.js';
import { Survivor, preloadSurvivor } from '../render/survivor.js';
import { Fx } from '../render/fx.js';
import { BaseGfx } from '../render/basegfx.js';
import { BUILD, BUILD_IDS } from '../../../shared/base.js';
import { Hud } from '../ui/hud.js';
import { Menus } from '../ui/menus.js';
import { Audio } from '../audio/audio.js';
import { Input, keyLabel } from './input.js';
import { LocalSession } from './session.js';
import { loadSave, persist, grantAccountXp, BASE_MAPS } from './save.js';
import { ensureMissions, checkMissions, checkDaily, fmtTime } from './progress.js';
import { addPassPoints, rollSeason, runPoints, seasonName } from './pass.js';
import { SURVIVOR, ZT, mapById, nightAt, PLAYER_COLORS, shipById } from '../../../shared/data.js';
import { CAM_EL } from '../render/core.js';
import { NetClient } from '../net/client.js';
import { icon } from '../ui/icons.js';

const TIPS = [
  'Ton survivant tire tout seul : concentre-toi sur tes déplacements.',
  'Une arme au niveau maximum + le bonus associé = une évolution surpuissante.',
  'La roulade (Espace) te rend intouchable un court instant.',
  'Les zombies radioactifs (verts fluo) lâchent souvent des soins.',
  'En mode classé, tes victimes remplissent ta jauge de malédiction : une meute part vers le rival en tête.',
  'La nuit tombe au bout de quelques minutes : reste près des lampadaires.',
  'Chaque mission accomplie rapporte des pièces et une gemme.',
];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class App {
  constructor() {
    this.save = loadSave();
    ensureMissions(this.save);
    this.state = 'boot'; this.overlay = null;
    this.session = null; this.me = 0;
    this.banner = null; this.hint = null; this.lvlFx = 0; this.comboPop = 0;
    this.camL = { x: 0, y: 0 }; this.slow = 0;
    this.show = { x: 0, z: 0, spin: 0, rect: null, decor: [] };
    this.fpsS = { t: 0, n: 0, v: 60 };
    this.perf = { t: 0, n: 0, level: 0 };
    this.missionT = 0; this.flags = {};
  }
  setLoad(p, tip) { const f = document.getElementById('loadFill'); if (f) f.style.width = Math.round(p * 100) + '%'; if (tip) document.getElementById('loadTip').textContent = tip; }
  async boot() {
    const tick = () => new Promise(r => requestAnimationFrame(() => r()));
    try {
      this.setLoad(0.08, TIPS[Math.floor(Math.random() * TIPS.length)]);
      await (document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]) : Promise.resolve());
      await tick();
      const mobile = matchMedia('(pointer: coarse)').matches;
      this.core = new Core(document.getElementById('gl'), { mobile });
      this.setLoad(0.25); await tick();
      this.nature = new Nature(this.core);
      this.core.noiseTex = this.nature.noise;
      this.ground = new Ground(this.core, this.nature);
      this.grass = new Grass(this.core, this.nature);
      this.flora = new Flora(this.core, this.nature);
      this.motes = new Motes(this.core, this.nature);
      this.props = new Props(this.core, this.nature);
      this.movers = new Float32Array(700 * 4);
      this.setLoad(0.45); await tick();
      this.zombies = new Zombies(this.core);
      this.fx = new Fx(this.core);
      this.survivors = [new Survivor(this.core.scene)];
      this.baseGfx = new BaseGfx(this.core, this.props);
      this.build = { type: null, rot: 0 };
      this.buildShowcase();
      this.setLoad(0.55, 'Chargement des modèles…');
      const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
      await wait(Promise.all([preloadSurvivor(SURVIVOR), preloadZombies(), preloadProps(), this.ground.preload(this.currentMap().id)]), 25000);
      this.setLoad(0.62); await tick();
      this.hud = new Hud(document.getElementById('hud'));
      this.audio = new Audio(this.save.settings);
      this.input = new Input(document.getElementById('hud'), () => this.save.settings.keys);
      this.input.touchAllowed = () => this.state === 'play';
      this.input.onAction = (a, pid) => this.onAction(a, pid);
      this.input.onKey = e => this.menus.onKey(e);
      this.input.onPadButton = (i, b) => this.menus.onPad(i, b);
      this.input.onTouchMode = () => this.resize();
      if (mobile) this.input.setTouch(true);
      this.net = new NetClient(this);
      this.menus = new Menus(this);
      this.applyTheme();
      try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme()); } catch (e) { /* ancien navigateur */ }
      this.applyQuality();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.autoPause(); });
      window.addEventListener('blur', () => this.autoPause());
      this.initDecor();
      this.initBaseControls();
      const rot = document.getElementById('rotate');
      rot.innerHTML = `<div class="rot-box"><span class="rot-ic">${icon('smartphone')}</span><h2>Tourne ton téléphone</h2><p>Le jeu se joue à l'horizontale, comme une console.</p><button class="btn small" id="rotOk">Jouer en vertical</button></div>`;
      document.getElementById('rotOk').onclick = () => { this.portraitOk = true; this.checkOrientation(); };
      this.setLoad(0.8, 'Préparation des shaders…'); await tick();
      // Préchauffage : compile tous les shaders maintenant plutôt qu'en pleine partie
      this.updateWorld3D(0, true);
      this.core.renderer.compile(this.core.scene, this.core.camera);
      this.setLoad(1, 'Prêt !');
      const daily = checkDaily(this.save);
      const rolled = rollSeason(this.save);
      persist(this.save);
      if (rolled) setTimeout(() => this.menus.toast(`${seasonName(rolled.season)} terminée : +${rolled.coins} pièces · +${rolled.gems} gemmes`, 'ticket', 'gem'), 1400);
      this.menus.refreshHome();
      this.setState('menu', 'home');
      if (daily) setTimeout(() => this.menus.toast(`+${daily.coins} pièces · +${daily.gems} gemme${daily.gems > 1 ? 's' : ''}`, 'gift', 'gem'), 900);
      this.last = performance.now();
      requestAnimationFrame(t => this.frame(t));
      setTimeout(() => document.getElementById('loading').classList.add('done'), 150);
      const params = new URLSearchParams(location.search);
      if (params.get('room')) this.menus.joinFromLink(params.get('room'));
      else if (params.get('mode') === 'online') this.menus.open('pMulti');
      else if (params.get('mode') === 'base') this.startBase(false);
    } catch (err) {
      console.error(err);
      const l = document.getElementById('loading');
      const msg = /WebGL|context/i.test(String(err && err.message)) ? 'Ton navigateur ne peut pas afficher la 3D (WebGL désactivé ou non pris en charge). Essaie avec une version récente de Chrome, Edge, Firefox ou Safari, et vérifie que l\'accélération matérielle est activée.' : 'Erreur au chargement : ' + (err && err.message);
      l.insertAdjacentHTML('beforeend', `<p class="err"></p>`);
      l.querySelector('.err').textContent = msg;
    }
  }
  setState(s, overlay) {
    this.state = s; this.overlay = overlay || null;
    for (const el of document.querySelectorAll('.overlay')) el.classList.toggle('on', el.id === overlay);
    document.getElementById('pauseBtn').style.display = s === 'play' ? 'grid' : 'none';
    if (s !== 'play') this.input.releaseTouch();
    this.checkOrientation();
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.tagName !== 'INPUT') ae.blur();
    if (s === 'menu') { this.audio.intensity = 0; }
  }
  resize() {
    const W = window.innerWidth, H = window.innerHeight;
    const cs = getComputedStyle(document.getElementById('safe'));
    const safe = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    this.core.touchView = this.input.touch;
    this.core.resize(W, H);
    this.checkOrientation();
    this.hud.resize(W, H, safe, this.save.settings.uiScale, this.input.touch);
    this.hud.keyLabels = this.keyLabels();
  }
  // Téléphone tenu en vertical pendant une partie : le jeu se joue en paysage, on propose de tourner l'écran
  checkOrientation() {
    const el = document.getElementById('rotate');
    if (!el || !this.input) return;
    const inGame = !!this.session && ['play', 'pause', 'levelup', 'revive'].includes(this.state);
    const show = this.input.touch && inGame && window.innerHeight > window.innerWidth && !this.portraitOk;
    if (show === el.classList.contains('on')) return;
    el.classList.toggle('on', show);
    if (show) {
      this.input.releaseTouch();
      if (this.state === 'play' && !this.overlay && !this.session.net) { this.rotPaused = true; this.pause(); }
    } else if (this.rotPaused) { this.rotPaused = false; if (this.state === 'pause') this.resume(); }
  }
  keyLabels() {
    const K = this.save.settings.keys;
    const l = a => keyLabel(K[a][0]);
    return { dash: l('dash'), nova: l('nova'), over: l('over'), hole: l('hole') };
  }
  // Thème clair / sombre des interfaces (« auto » suit le réglage du système)
  applyTheme() {
    const t = this.save.settings.theme || 'auto';
    let dark = t === 'dark';
    if (t === 'auto') { try { dark = matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { dark = false; } }
    this.themeDark = dark;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (this.hud) this.hud.dark = dark;
    const b = document.getElementById('hTheme');
    if (b) { b.innerHTML = icon(dark ? 'sun' : 'moon'); b.title = dark ? 'Passer en mode clair' : 'Passer en mode sombre'; }
  }
  applyQuality() {
    const q = this.save.settings.quality;
    const mobile = this.input && this.input.touch;
    const id = q === 'auto' ? (mobile ? 'medium' : 'high') : q;
    this.perf.level = 0; this.perf.t = 0; this.perf.n = 0;
    this.core.setQuality(id, true);
    this.grass.setMap(this.currentMap().id);
    this.zombies.setShadows(this.core.q.shadows >= 4096);
  }
  // Qualité automatique : si le PC peine (< 50 FPS pendant 4 s), on descend d'un cran
  perfCheck(raw) {
    if (this.save.settings.quality !== 'auto' || raw > 0.25 || this.state !== 'play') return;
    const P = this.perf;
    P.t += raw; P.n++;
    if (P.t < 4) return;
    const fps = P.n / P.t; P.t = 0; P.n = 0;
    if (fps >= 50) return;
    const order = ['ultra', 'high', 'medium', 'low'], i = order.indexOf(this.core.qualityId);
    if (i < order.length - 1) {
      this.core.setQuality(order[i + 1], true);
      this.grass.setMap(this.currentMap().id);
      this.menus.toast('Qualité : ' + this.core.q.label, 'monitor', 'info');
    }
  }
  currentMap() { return this.session ? this.session.view.map : mapById(this.save.map); }
  /** Carte réellement jouée dans un mode (la Défense de base n'existe que sur certaines cartes). */
  mapFor(mode) { const m = this.save.map; return mode === 'base' && !BASE_MAPS.includes(m) ? 'foret' : m; }

  /* ---------- Parties ---------- */
  playerDesc(id, shipId, name, color) {
    return { id, ship: shipId, name, color, perm: this.save.perm };
  }
  startLocal() {
    this.audio.init();
    const s = this.save;
    const players = [this.playerDesc(0, SURVIVOR, s.name, null)];
    for (const m of s.missions) delete m.lock;
    persist(s);
    this.session = new LocalSession({ mode: 'solo', map: s.map, players, spawnR: this.spawnR() });
    this.me = 0;
    this.beginSession();
    const map = this.session.view.map;
    this.showBanner(map.name.toUpperCase(), map.icon, '#ffcb3d', 2.2);
    if (!s.tutorialDone) this.tutorial = { step: 0, t: 0 };
  }
  // Défense de base : protéger le drapeau, construire entre les vagues
  startBase() {
    this.audio.init();
    const s = this.save;
    const players = [this.playerDesc(0, SURVIVOR, s.name, null)];
    this.session = new LocalSession({ mode: 'base', map: this.mapFor('base'), players, spawnR: this.spawnR() });
    this.me = 0;
    this.build.type = null;
    this.beginSession();
    this.showBanner('DÉFENSE DE BASE', 'flag', '#ffcb3d', 2.6, 'Protège le drapeau');
    if (!s.baseHelp) {
      s.baseHelp = true; persist(s);
      this.hint = { text: this.input.touch ? 'Stick rouge : tirer · Touche une construction pour bâtir' : 'Clic gauche : tirer · Clic droit ou C : couper du bois / réparer · 1-4 : construire · molette ou T : tourner', life: 14 };
    }
  }
  // Partie en ligne : la simulation tourne sur le serveur
  startOnline(session) {
    this.audio.init();
    if (this.session) this.endSession();
    this.session = session;
    this.me = session.me;
    this.beginSession();
    const map = session.view.map;
    this.showBanner(session.mode === 'versus' ? (session.ranked ? 'PARTIE CLASSÉE' : 'AFFRONTEMENT') : 'COOP EN LIGNE', session.mode === 'versus' ? 'swords' : 'users', '#ffcb3d', 2.4, map.name);
  }
  onOnlineEnd(results, coins) {
    const s = this.save, me = results.players.find(p => p.id === this.me);
    s.coins += coins || 0;
    const ups = me ? grantAccountXp(s, Math.round(me.kills / 5 + results.time / 4 + me.lvl * 4)) : [];
    let pts = 0, tiers = [];
    if (me) {
      const st = s.stats;
      st.online++; st.kills += me.kills || 0; st.time += results.time || 0; st.coins += coins || 0;
      pts = runPoints({ time: results.time, kills: me.kills });
      tiers = addPassPoints(s, pts);
    }
    persist(s);
    this.passToast(tiers);
    this.audio.stopMusic();
    if (me && results.mode === 'versus' && me.place === 1) this.audio.play('win'); else this.audio.play('gameover');
    this.menus.openOver({ local: false, results, coins, ups, pts });
    if (ups.length) this.menus.toast('Niveau de compte ' + s.alvl + ' !', 'shield', 'gem');
  }
  passToast(tiers) {
    if (tiers.length) setTimeout(() => this.menus.toast(`Passe de combat : palier ${tiers[tiers.length - 1]} atteint !`, 'ticket', 'gem'), 700);
  }
  beginSession() {
    this.fx.clear(); this.fx.localId = this.me;
    this.fx.dmgNums = this.save.settings.dmgNums; this.fx.shakeOn = this.save.settings.shake;
    this.camL.x = this.camL.y = 0; this.lvlFx = 0; this.comboPop = 0; this.banner = null; this.hint = null;
    this.flags = { night: false, record: false };
    this.menus.closeLevelStrip();
    this.resize();
    this.setState('play', null);
    this.audio.startMusic();
    this.menus.tryFullscreen();
  }
  spawnR() { return Math.max(700, Math.hypot(this.core.viewHX, this.core.viewHZ) + 60); }
  endSession() {
    if (this.session && this.session.net) this.net.leaveRoom();
    if (this.build) this.build.type = null;
    const bb = document.getElementById('buildBar'); if (bb) bb.classList.remove('on');
    this.session = null;
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { /* rien */ }
    this.fx.clear(); this.fx.hideAll();
    for (const s of this.survivors) s.hide();
    this.audio.intensity = 0;
    this.menus.closeLevelStrip();
    this.resize();
  }
  onAction(a, pid) {
    this.audio.init();
    if (a === 'pause') { if (this.state === 'play') this.pause(); else if (this.state === 'pause') this.resume(); return; }
    if (this.state !== 'play' || !this.session) return;
    if (pid === 0) this.input.vibrate(12, this.save.settings.vib);
    if (this.session.net) { if (pid === 0) this.net.ability(a); return; }
    if (pid !== 0) return;
    const ok = this.session.ability(pid, a);
    if (!ok) this.audio.play('deny');
  }
  pause() {
    if (this.state !== 'play') return;
    if (this.session && this.session.net) { this.menus.openPause(true); return; }
    this.menus.openPause(false);
  }
  resume() { if (this.state === 'pause') { this.setState('play', null); } else if (this.state === 'play' && this.overlay === 'pPause') this.setState('play', null); }
  autoPause() { if (this.state === 'play' && this.session && !this.session.net) this.pause(); this.input.down.clear(); }

  /* ---------- Boucle ---------- */
  frame(now) {
    const raw = (now - this.last) / 1000;
    this.last = now;
    let dt = clamp(raw, 0, 0.1);
    this.fpsS.t += raw; this.fpsS.n++;
    if (this.fpsS.t > 0.5) { this.fpsS.v = this.fpsS.n / this.fpsS.t; this.fpsS.t = 0; this.fpsS.n = 0; }
    this.perfCheck(raw);
    this.input.pollPads();
    const ts = now / 1000;
    if (this.slow > 0) { this.slow -= dt; dt *= 0.35; }
    try {
      if (this.session) this.updateGame(dt, ts);
      this.net.update(dt);
      this.render(ts, dt);
    } catch (err) { console.error(err); }
    requestAnimationFrame(t => this.frame(t));
  }
  collectInputs() {
    const inputs = new Map(), view = this.session.view;
    const ids = [this.session.net ? this.me : 0];
    for (const id of ids) {
      const pid = this.session.net ? 0 : id;
      const [mx, my] = this.input.move(pid);
      const inp = { mx, my, ax: 0, ay: 0, aim: false };
      const pad = this.input.padAim(pid);
      const p = view.playerById(id);
      const ta = pid === 0 && this.input.touch ? this.input.touchAim() : null;
      if (pad) { inp.ax = pad[0]; inp.ay = pad[1]; inp.aim = true; }
      else if (ta) { inp.ax = ta[0]; inp.ay = ta[1]; inp.aim = true; }
      else if (pid === 0 && this.save.settings.aim === 'mouse' && !this.input.touch && this.input.mouse.in && p) {
        const g = this.core.groundAt(this.input.mouse.x, this.input.mouse.y, { x: 0, y: 0 });
        if (g) { inp.ax = g.x - p.x; inp.ay = g.y - p.y; inp.aim = Math.hypot(inp.ax, inp.ay) > 8; }
      }
      if (view.base) {
        const bt = this.input.mouse.buttons, building = pid === 0 && !!this.build.type;
        inp.fire = pid === 0 && !building && (bt & 1) === 1 && this.input.mouse.in;
        inp.use = (pid === 0 && !building && (bt & 2) === 2) || this.input.pressed(pid === 0 ? ['KeyC'] : ['Numpad0']);
        // tactile : on tire en tenant le stick de tir (glisser = viser, toucher = visée auto) ; sinon on coupe / répare
        if (this.input.touch && pid === 0) { const f = this.input.touchFire(); inp.fire = f; inp.auto = f && !inp.aim; inp.use = !f; }
        if (this.input.padFor(pid)) {
          const pad = this.input.padFor(pid);
          if (pad.buttons[7] && pad.buttons[7].pressed) inp.fire = true;
          if (pad.buttons[2] && pad.buttons[2].pressed) inp.use = true;
        }
      }
      inputs.set(id, inp);
    }
    return inputs;
  }
  updateGame(dt, ts) {
    const S = this.session;
    this.updateBuildBar();
    const blocked = this.state !== 'play' || (!S.net && !!S.needsChoice());
    const events = S.update(dt, this.collectInputs(), blocked);
    for (const e of events) this.onEvent(e);
    const view = S.view;
    this.fx.step(this.state === 'play' || S.net ? dt : 0, view);
    if (S.net) this.fx.netFlames(view, dt);
    if (this.fx.slow > 0) { this.slow = Math.max(this.slow, this.fx.slow); this.fx.slow = 0; }
    this.lvlFx = Math.max(0, this.lvlFx - dt * 1.1);
    this.comboPop = Math.max(0, this.comboPop - dt * 5);
    if (this.banner) { this.banner.life -= dt; if (this.banner.life <= 0) this.banner = null; }
    const me = view.playerById(this.me);
    if (me) {
      if (me.hurtT > 0) me.hurtT -= dt;
      this.audio.listener.x = me.x; this.audio.listener.y = me.y;
      // Intensité musicale : nombre de zombies proches + boss
      let near = 0, boss = false;
      for (const e of view.enemies) { if (e.boss) boss = true; if (Math.abs(e.x - me.x) < 500 && Math.abs(e.y - me.y) < 400) near++; }
      const target = clamp(near / 60 + (boss ? 0.4 : 0) + (view.t > 300 ? 0.15 : 0), 0, 1);
      this.audio.intensity += (target - this.audio.intensity) * Math.min(1, dt * 0.8);
    }
    // Fin de partie (prioritaire sur un choix d'amélioration arrivé au même instant)
    if (!S.net && S.over && (this.state === 'play' || this.state === 'levelup')) this.onLocalOver();
    // Choix d'amélioration
    else if (!S.net) {
      const need = S.needsChoice();
      if (need && this.state === 'play') this.menus.openLevelUp(need);
    } else this.menus.updateLevelStrip(me);
    // Missions (solo)
    if (!S.net && this.state === 'play') {
      this.missionT -= dt;
      if (this.missionT <= 0 && me) {
        this.missionT = 0.5;
        for (const m of checkMissions(this.save, view, me)) { persist(this.save); this.menus.toast(`Mission accomplie : ${m.text} · +${m.coins} pièces, +1 gemme`, 'circle-check', 'ok'); this.audio.play('mission'); this.passToast(m.tiers); }
      }
      if (!this.flags.record && this.save.best > 30 && view.t > this.save.best) { this.flags.record = true; this.showBanner('NOUVEAU RECORD', 'trophy', '#ffcb3d', 2.5); this.audio.play('chest'); }
    }
    if (!this.flags.night && view.map.night.base < 0.3 && view.t > view.map.night.start + 5) { this.flags.night = true; this.showBanner('LA NUIT TOMBE', 'moon', '#a9c6ff', 2.4); }
    this.updateTutorial(dt, me);
  }
  updateTutorial(dt, me) {
    const T = this.tutorial;
    if (!T || !me) { if (this.hint) { this.hint.life -= dt; if (this.hint.life <= 0) this.hint = null; } return; }
    const K = this.save.settings.keys;
    const steps = [
      { text: this.input.touch ? 'Joystick à gauche : déplace-toi' : `Déplace-toi avec ${keyLabel(K.up[0])} ${keyLabel(K.left[0])} ${keyLabel(K.down[0])} ${keyLabel(K.right[0])} ou les flèches`, done: () => T.moved > 1.2 },
      { text: 'Ton survivant tire tout seul', sub: this.input.touch ? 'Glisse le stick rouge à droite pour viser' : '', done: () => T.t > 4 },
      { text: 'Ramasse les cristaux pour monter de niveau', done: () => me.lvl >= 2 && !me.opts },
      { text: this.input.touch ? 'Bouton bleu : roulade pour esquiver' : `${keyLabel(K.dash[0])} : roulade pour esquiver`, done: () => T.dashed },
    ];
    T.t += dt;
    if (me.moving) T.moved = (T.moved || 0) + dt;
    const s = steps[T.step];
    if (!s) { this.tutorial = null; this.save.tutorialDone = true; persist(this.save); this.hint = { text: 'À toi de jouer !', life: 2 }; return; }
    this.hint = { text: s.text, sub: s.sub, life: 1 };
    if (s.done()) { T.step++; T.t = 0; this.audio.play('click'); }
  }
  showBanner(text, icon, col, life = 2, sub) { this.banner = { text, icon, col, life, max: life, sub }; }
  // Événements de la simulation → effets, sons, annonces
  onEvent(e) {
    const view = this.session.view, me = this.me, A = this.audio;
    this.fx.onEvent(e, view);
    const mine = e.pid === me;
    const pos = e.x !== undefined ? e : null;
    switch (e.e) {
      case 'fire': A.play(e.w === 'shotgun' ? 'shotgun' : 'shoot', 0, mine ? null : pos); break;
      case 'launch': A.play('rocket', 0, mine ? null : view.playerById(e.pid)); break;
      case 'hit': if (mine) A.play('hit'); break;
      case 'kill': A.play('kill', 0, pos); if (e.boss) { A.play('boom'); this.input.vibrate([60, 40, 90], this.save.settings.vib); } break;
      case 'boom': A.play('boom', 0, pos); break;
      case 'ring': A.play('nova', 0, mine ? null : pos); break;
      case 'bolt': A.play('bolt'); break;
      case 'gem': if (mine) A.play('gem', e.n); break;
      case 'coin': if (mine) A.play('coin'); break;
      case 'heal': if (mine) A.play('heal'); break;
      case 'magnet': if (mine) { A.play('heal'); this.showBanner('ATTRACTION TOTALE', 'magnet', '#9be9ff', 1.4); } break;
      case 'chest': if (mine) A.play('chest'); break;
      case 'hurt': if (mine) { A.play('hurt'); this.input.vibrate(35, this.save.settings.vib); const p = view.playerById(me); if (p) p.hurtT = 0.25; if (this.session.net) this.session.hurtT = 0.25; } break;
      case 'dash': A.play('dash', 0, mine ? null : pos); if (mine && this.tutorial) this.tutorial.dashed = true; break;
      case 'mega': A.play('bomb'); if (mine && !e.revive) this.showBanner('MÉGA-BOMBE', 'a-bomb', '#ffcb3d', 1.4); if (e.revive) this.showBanner('DE RETOUR !', 'heart', '#ff8fb8', 2); break;
      case 'rage': if (mine) { A.play('rage'); this.showBanner('RAGE', 'a-rage', '#ff5a5f', 1.2); } break;
      case 'tornado': if (mine) { A.play('tornado'); this.showBanner('TORNADE', 'a-tornado', '#c9a6ff', 1.1); } break;
      case 'deny': if (mine) A.play('deny'); break;
      case 'lvl': if (mine) { this.lvlFx = 1; } break;
      case 'combo': if (mine) { A.play('combo'); this.showBanner('COMBO ×' + e.n, 'flame', '#ffcb3d', 1.5); } break;
      case 'multi': if (mine) A.play('combo'); break;
      case 'evo': if (mine) { A.play('evo'); this.showBanner('ÉVOLUTION !', 'sparkles', '#ff8a3d', 2.4); } break;
      case 'blood': A.play('boss'); this.showBanner('NUIT SANGLANTE', 'moon', '#ff4f5e', 3); break;
      case 'horde': A.play('horde'); this.showBanner('LA HORDE ARRIVE', 'triangle-alert', '#ffcb3d', 2); break;
      case 'boss': A.play('boss'); this.showBanner('UN MASTODONTE APPROCHE', 'boss', '#ff6b6b', 2.8); this.input.vibrate([80, 60, 80], this.save.settings.vib); break;
      case 'banner': this.showBanner(e.text, 'trophy', '#ffcb3d', 2.2); break;
      // Défense de base
      case 'wave': A.play('horde'); this.showBanner('VAGUE ' + e.n, 'zombie', '#ff6b6b', 2.4, e.dirs.length > 1 ? e.dirs.length + ' hordes arrivent' : 'La horde arrive'); break;
      case 'waveEnd': A.play('levelup'); this.showBanner('VAGUE ' + e.n + ' REPOUSSÉE', 'shield', '#7be37b', 2.4, '+' + e.bonus + ' bois'); break;
      case 'built': A.play('click'); this.fx.puff(e.x, e.y, 6, 14, 60, true); break;
      case 'sbreak': if (!e.quiet) A.play('boom', 0, { x: e.x, y: e.y }); this.fx.chunk(e.x, e.y, '#6b4a2a', 14, 220, 5); this.fx.puff(e.x, e.y, 8, 22, 80, true); break;
      case 'chop': A.play('hit', 0, mine ? null : pos); this.fx.chunk(e.x, e.y, '#c89a5a', 4, 160, 3); break;
      case 'felled': A.play('boom', 0, { x: e.x, y: e.y }); this.fx.chunk(e.x, e.y, '#6b4a2a', 16, 240, 6); this.fx.puff(e.x, e.y, 10, 26, 90, true); break;
      case 'tfire': A.play('shoot', 0, { x: e.x, y: e.y }); this.fx.burst(e.x, e.y, '#ffd27a', 3, 120, 24); break;
      case 'flaghit': if (!this._flagWarn || this._flagWarn < performance.now() - 6000) { this._flagWarn = performance.now(); this.menus.toast('Le drapeau est attaqué !', 'flag', 'info'); A.play('hurt'); } break;
      case 'flaglost': this.showBanner('LE DRAPEAU EST TOMBÉ', 'flag', '#ff4f5e', 3, 'Vague ' + e.wave); A.play('gameover'); break;
      case 'spit': A.play('spit', 0, pos); break;
      case 'down': {
        const p = view.playerById(e.pid);
        this.showBanner((mine ? 'TU ES À TERRE' : (p ? p.name : 'Un coéquipier') + ' EST À TERRE'), 'heart-pulse', '#ff8a8a', 2, 'Retour dans 10 s');
        break;
      }
      case 'up': { const p = view.playerById(e.pid); this.menus.toast((p ? p.name : 'Un coéquipier') + ' est de retour !', 'heart', 'ok'); A.play('heal'); break; }
      case 'dead': {
        const p = view.playerById(e.pid);
        if (mine) { A.play('gameover'); this.showBanner('ÉLIMINÉ · ' + e.place + (e.place === 1 ? 'er' : 'e'), 'skull', '#ff6b6b', 3, ''); }
        else this.menus.toast(`${p ? p.name : 'Un joueur'} est éliminé (${e.place}${e.place === 1 ? 'er' : 'e'})`, 'skull', 'bad');
        break;
      }
      case 'curse': {
        const from = view.playerById(e.from), to = view.playerById(e.to);
        if (e.to === me) { A.play('curse'); this.showBanner('MEUTE MAUDITE EN APPROCHE', 'ghost', '#c9a6ff', 2.4, 'Envoyée par ' + (from ? from.name : 'un rival')); }
        else if (e.from === me) this.menus.toast('Meute maudite envoyée à ' + (to ? to.name : 'un rival'), 'ghost', 'gem');
        break;
      }
      case 'levelup': if (mine && this.session.net) { A.play(e.chest ? 'chest' : 'levelup'); } break;
    }
  }
  onLocalOver() {
    const S = this.session, w = S.world;
    this.audio.play('gameover');
    this.input.vibrate([100, 50, 150], this.save.settings.vib);
    if (w.mode === 'solo' && !w.base && !w.players[0].revived && (this.save.coins >= 150 || this.save.gems >= 3)) this.menus.openRevive();
    else this.finishLocal();
  }
  finishLocal() {
    const S = this.session, w = S.world, p = w.players[0], save = this.save;
    const tiers = [];
    for (const m of checkMissions(save, w, p)) { this.menus.toast(`Mission accomplie : ${m.text}`, 'circle-check', 'ok'); tiers.push(...m.tiers); }
    const earned = w.players.reduce((a, q) => a + w.earnings(q), 0) + (w.base ? w.base.wave * 25 : 0);
    if (w.base) save.bestWave = Math.max(save.bestWave || 0, w.base.wave);
    const prevBest = save.best;
    save.mapBest[w.map.id] = Math.max(save.mapBest[w.map.id] || 0, w.t);
    save.coins += earned; save.runs++;
    save.gems += w.players.reduce((a, q) => a + q.gemsRun, 0);
    const axpBefore = save.axp / (100 + 60 * (save.alvl - 1));
    const kills = w.players.reduce((a, q) => a + q.kills, 0);
    const axp = Math.round(kills / 5 + w.t / 4 + w.bossKills * 40 + p.lvl * 4);
    const ups = grantAccountXp(save, axp);
    const rec = w.t > prevBest;
    if (rec) save.best = w.t;
    save.bestKills = Math.max(save.bestKills, p.kills);
    save.bestLvl = Math.max(save.bestLvl, p.lvl);
    save.bestCombo = Math.max(save.bestCombo, p.bestCombo);
    const st = save.stats;
    st.kills += kills; st.time += w.t; st.boss += w.bossKills || 0; st.coins += earned;
    st.elites += w.players.reduce((a, q) => a + (q.eliteKills || 0), 0);
    if (w.base) st.base++;
    const pts = runPoints({ time: w.t, kills, boss: w.bossKills || 0, waves: w.base ? Math.max(0, w.base.wave - 1) : 0 });
    tiers.push(...addPassPoints(save, pts));
    persist(save);
    this.audio.stopMusic();
    this.menus.openOver({ local: true, rec, earned, axp, ups, axpBefore, world: w, player: p, pts });
    this.passToast(tiers);
  }

  /* ---------- Rendu ---------- */
  render(ts, dt) {
    const S = this.session;
    if (S && S.lerpIn) S.lerpIn();
    try {
      this.updateWorld3D(ts, false, dt);
      const view = S ? S.view : null;
      const me = view ? view.playerById(this.me) : null;
      let red = this.fx.hurt * 2;
      if (me && !me.down) { const r = me.hp / me.maxHp; if (r < 0.3) red = Math.max(red, (0.3 - r) / 0.3 * (0.45 + 0.25 * Math.sin(ts * 6))); }
      const warm = me && me.overT > 0 ? 0.5 + 0.2 * Math.sin(ts * 8) : 0;
      this.core.render({ red: clamp(red, 0, 1), warm, menu: !S });
      this.hud.begin();
      if (S && view && me) {
        if (!this.core.composer) this.hud.overlay({ red, warm, flash: this.fx.flash });
        else this.hud.overlay({ red: 0, warm: 0, flash: this.fx.flash });
        this.hud.world(view, this.fx, this.core, this.me);
        this.hud.draw({
          view, me: this.me, ts, fx: this.fx, core: this.core, touch: this.input.touch, mode: view.mode,
          banner: this.banner, hint: this.hint, lvlFx: this.lvlFx, comboPop: this.comboPop, input: this.input, press: this.input.pressFx,
          pending: S.net && me.opts && !this.menus.stripOpen, fpsOn: this.save.settings.fps, fpsVal: this.fpsS.v,
        });
        this.input.layout = this.hud.touchLayout;
        this.placeBuildBar();
      } else if (this.save.settings.fps) { this.hud.text(Math.round(this.fpsS.v) + ' FPS', this.hud.W - 12, this.hud.H - 12, 13, '#fff', 'right', 3); }
    } finally { if (S && S.lerpOut) S.lerpOut(); }
  }
  updateWorld3D(ts, warm, dt = 0) {
    const core = this.core, S = this.session, map = this.currentMap();
    this.ground.setMap(map.id);
    if (this.grassMap !== map.id) { this.grassMap = map.id; this.grass.setMap(map.id); }
    this.nature.setMap(map.id); this.flora.setMap(map.id); this.motes.setMap(map.id);
    const baseV = S && S.view.base;
    this.props.setMap(map.id, baseV ? 340 : 150);
    let night;
    if (S) {
      const view = S.view, me = view.playerById(this.me);
      // Caméra : suit le joueur, légère avance dans le sens de la course
      let tx, tz;
      if (!me || me.out) { tx = view.cx; tz = view.cy; } else { tx = me.x; tz = me.y; }
      if (me && me.out) { const alive = view.players.find(q => !q.out); if (alive) { tx = alive.x; tz = alive.y; } }
      const lead = me && me.moving;
      const lk = Math.min(1, dt * 3);
      this.camL.x += ((lead ? me.lmx * 50 : 0) - this.camL.x) * lk; this.camL.y += ((lead ? me.lmy * 50 : 0) - this.camL.y) * lk;
      core.camT.x = tx + this.camL.x; core.camT.z = tz + this.camL.y;
      if (this.show.off) { core.camera.clearViewOffset(); this.show.off = false; this.show.ped.visible = false; }
      const d = core.camDist * (1 - this.fx.zoom * 0.9);
      let sx = 0, sz = 0;
      if (this.fx.shake > 0 && this.state === 'play') { sx = (Math.random() - 0.5) * this.fx.shake * 2.6; sz = (Math.random() - 0.5) * this.fx.shake * 2.6; }
      core.camera.position.set(core.camT.x + sx, Math.sin(CAM_EL) * d, core.camT.z + Math.cos(CAM_EL) * d + sz);
      core.camera.lookAt(core.camT.x + sx, 0, core.camT.z + sz);
      night = nightAt(view.map, view.t);
      this.ground.update(); this.grass.update(core.qualityId); this.flora.update(core.qualityId);
      this.nature.update(ts, dt || 0.016, this.movers, this.fillMovers(view));
      this.props.setSeeThrough(view.players.filter(q => !q.out));
      if (baseV) { const rem = baseV.w.props.removed; this.props.update(pr => rem.has(pr.key), ts, baseV.removedVer); }
      else this.props.update(null, ts);
      core.setAtmosphere(map.id, night, ts);
      this.props.updateLights(night, core.camT.x, core.camT.z);
      this.motes.update(core.camT.x, core.camT.z, night);
      this.updateLights(night, me);
      this.zombies.update(view.enemies, this.fx.corpses, ts, view.players);
      // Survivants
      while (this.survivors.length < view.players.length) this.survivors.push(new Survivor(core.scene));
      this.survivors.forEach((sv, i) => {
        const p = view.players[i];
        if (!p || p.out) { sv.hide(); return; }
        sv.setLook(p.ship); sv.setKit(p.up || {});
        sv.setColorRing(view.players.length > 1 ? (p.color || PLAYER_COLORS[i % 8]) : null);
        sv.update(p, ts, dt || 0.016);
      });
      this.fx.render(view, ts);
      this.baseGfx.update(view.base, ts, view.base ? this.buildPreview(view) : null);
      this.baseGfx.updateAxe(this.survivors[0], me, ts);
    } else {
      this.baseGfx.hide();
      night = Math.max(nightAt(map, 0), 0.68);
      this.menuCamera(ts, dt);
      this.ground.update(); this.grass.update(core.qualityId); this.flora.update(core.qualityId);
      this.nature.update(ts, dt || 0.016, this.movers, 0);
      const SH = this.show;
      this.props.setSeeThrough(null);
      this.props.update(pr => pr.y > SH.z - 90 && Math.abs(pr.x - SH.x) < 260, ts);
      core.setAtmosphere(map.id, night, ts);
      this.props.updateLights(night, SH.x, SH.z);
      this.motes.update(SH.x, SH.z, night);
      this.updateLights(night, null);
      this.updateDecor(dt);
      this.zombies.update(this.show.decor, null, ts);
      this.fx.hideAll();
      for (let i = 1; i < this.survivors.length; i++) this.survivors[i].hide();
    }
    void warm;
    return night;
  }
  // Personnages qui couchent l'herbe : [x, z, rayon, force] pour chaque survivant, zombie et corps au sol
  fillMovers(view) {
    const M = this.movers, cx = this.core.camT.x, cz = this.core.camT.z, hx = this.core.viewHX + 100, hz = this.core.viewHZ + 100;
    let n = 0;
    const add = (x, z, r, s) => { if (n < 700 && Math.abs(x - cx) < hx && Math.abs(z - cz) < hz) { const i = n * 4; M[i] = x; M[i + 1] = z; M[i + 2] = r; M[i + 3] = s; n++; } };
    for (const p of view.players) if (!p.out) add(p.x, p.y, p.down ? 30 : 24, 1);
    for (const e of view.enemies) add(e.x, e.y, e.r * 1.7 + 4, 0.95);
    for (const c of this.fx.corpses) if (c.t < 1.2) add(c.x, c.y, c.r * 2.2, 1);
    return n;
  }
  updateLights(night, me) {
    const core = this.core;
    if (me && !me.out) {
      core.flash.position.set(me.x, 70, me.y);
      core.flash.target.position.set(me.x + Math.cos(me.aim) * 320, 0, me.y + Math.sin(me.aim) * 320);
      core.flash.intensity = night * 2.6;
      core.fill.position.set(me.x, 55, me.y); core.fill.color.setHex(0xffe2b0); core.fill.distance = 420; core.fill.intensity = night * 3;
      core.muzzle.position.set(me.x + Math.cos(me.aim) * 34, 28, me.y + Math.sin(me.aim) * 34);
      if (me.flameOn > 0) { core.muzzle.color.setHex(0xff7a1a); core.muzzle.intensity = 2.6 + Math.random() * 1.2; }
      else { core.muzzle.color.setHex(0xffc04a); core.muzzle.intensity = me.muzzle > 0 ? 2.4 : 0; }
    } else {
      core.flash.intensity = 0; core.muzzle.intensity = 0;
      core.fill.position.set(this.show.x + 120, 90, this.show.z + 160); core.fill.color.setHex(0x9fb4ff); core.fill.distance = 600; core.fill.intensity = this.session ? 0 : 3.5;
    }
  }

  /* ---------- Défense de base : construction ---------- */
  initBaseControls() {
    const cv = document.getElementById('hud');
    const bar = document.getElementById('buildBar');
    this.buildBarKey = '';
    const base = () => this.state === 'play' && this.session && this.session.view.base;
    cv.addEventListener('contextmenu', e => { if (base()) e.preventDefault(); });
    cv.addEventListener('mousedown', e => {
      if (!base() || !this.build.type) return;
      if (e.button === 2) { this.selectBuild(null); return; }
      if (e.button === 0) this.placeBuild();
    });
    cv.addEventListener('wheel', e => { if (base() && this.build.type) { this.build.rot += Math.sign(e.deltaY) * Math.PI / 4; e.preventDefault(); } }, { passive: false });
    // tactile : la construction suit le doigt et se pose quand on le lève
    this.input.buildMode = () => !!(base() && this.build.type);
    this.input.onPlace = (x, y) => { if (!base() || !this.build.type) return; this.input.mouse.x = x; this.input.mouse.y = y; this.input.mouse.in = true; this.placeBuild(); };
    window.addEventListener('keydown', e => {
      if (!base() || e.repeat) return;
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (i >= 0 && !this.session.needsChoice()) { this.selectBuild(this.build.type === BUILD_IDS[i] ? null : BUILD_IDS[i]); }
      else if (e.code === 'KeyB') this.selectBuild(this.build.type ? null : 'wall');
      else if (e.code === 'KeyT') this.build.rot += Math.PI / 4;
      else if (e.code === 'KeyX' && this.build.type) this.demolishAtCursor();
      else if (e.code === 'KeyN') { const b = this.session.view.base; if (b.phase === 'prep') b.skipPrep(); }
      else if (e.code === 'Escape' && this.build.type) { this.selectBuild(null); e.stopPropagation(); }
    }, true);
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || !base()) return;
      if (b.dataset.b === 'skip') { const v = this.session.view.base; if (v.phase === 'prep') v.skipPrep(); return; }
      this.selectBuild(this.build.type === b.dataset.b ? null : b.dataset.b);
    });
  }
  selectBuild(t) { this.build.type = t; this.buildBarKey = ''; if (t) this.audio.play('click'); }
  cursorGround() {
    const m = this.input.mouse;
    return this.core.groundAt(m.x, m.y, { x: 0, y: 0 });
  }
  buildPreview(view) {
    if (!this.build.type || this.state !== 'play') return null;
    const g = this.cursorGround(), me = view.playerById(this.me);
    if (!g || !me) return null;
    const x = Math.round(g.x / 8) * 8, y = Math.round(g.y / 8) * 8, rot = Math.round(this.build.rot / (Math.PI / 4)) * (Math.PI / 4);
    const ok = !view.base.canBuild(this.build.type, x, y, rot) && Math.hypot(x - me.x, y - me.y) <= 380;
    return { type: this.build.type, x, y, rot, ok };
  }
  placeBuild() {
    const view = this.session.view, me = view.playerById(this.me), pv = this.buildPreview(view);
    if (!pv || !me) return;
    const why = view.base.build(me, pv.type, pv.x, pv.y, pv.rot);
    if (why) {
      this.audio.play('deny');
      const msg = { bois: 'Pas assez de bois', loin: 'Trop loin', drapeau: 'Trop près du drapeau', place: 'La place est prise', arbre: 'Un obstacle gêne' }[why] || 'Impossible ici';
      this.menus.toast(msg, 'triangle-alert', 'info');
    }
  }
  demolishAtCursor() {
    const view = this.session.view, me = view.playerById(this.me), g = this.cursorGround();
    if (!g || !me) return;
    let best = null, bd = 60;
    for (const s of view.base.structs) { const d = Math.hypot(s.x - g.x, s.y - g.y); if (d < bd) { bd = d; best = s; } }
    if (best && view.base.demolish(me, best.id)) this.audio.play('click');
  }
  // Au doigt : la barre de construction se cale entre le joystick et les boutons de capacités
  placeBuildBar() {
    const T = this.hud.touchLayout, bar = document.getElementById('buildBar');
    const nb = T && T.buttons.find(b => b.id === 'nova');
    const x = nb && this.session && this.session.view.base ? Math.round((T.joy.x + T.joy.r * 1.25 + nb.x - nb.r * 1.15) / 2) : null;
    if (x === this._barX) return;
    this._barX = x;
    bar.style.left = x === null ? '' : x + 'px';
  }
  updateBuildBar() {
    const bar = document.getElementById('buildBar');
    const v = this.state === 'play' && this.session && this.session.view.base;
    if (!v) { if (bar.classList.contains('on')) bar.classList.remove('on'); return; }
    bar.classList.add('on');
    const key = Math.floor(v.wood) + ':' + this.build.type + ':' + v.phase;
    if (key === this.buildBarKey) return;
    this.buildBarKey = key;
    const ICON = { wall: 'fence', wall2: 'brick-wall', spikes: 'triangle-alert', turret: 'crosshair' };
    const short = this.input.touch;   // au doigt : noms courts (boutons compacts)
    bar.innerHTML = BUILD_IDS.map((id, i) => { const B = BUILD[id]; return `<button data-b="${id}" class="${this.build.type === id ? 'sel' : ''}" ${v.wood < B.wood ? 'data-poor="1"' : ''}><kbd>${i + 1}</kbd>${icon(ICON[id] || 'hammer')}<b>${short ? B.name.split(' ')[0] : B.name}</b><span>${B.wood} ${icon('trees')}</span></button>`; }).join('') +
      (v.phase === 'prep' ? `<button data-b="skip" class="skip"><kbd>N</kbd>${icon('play')}<b>${short ? 'Vague !' : 'Lancer la vague'}</b></button>` : '');
  }

  /* ---------- Scène du menu : feu de camp à la tombée de la nuit ---------- */
  buildShowcase() {
    const g = new THREE.Group();
    const SH = this.show;
    // Feu : flammes procédurales (shader) sur des plans tournés vers la caméra, braises, fumée, lumière vacillante
    const fireU = { uTime: { value: 0 } };
    const fireMat = new THREE.ShaderMaterial({
      uniforms: fireU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 uv = vUv; float t = uTime;
          float nz = n(vec2(uv.x * 5.0, uv.y * 4.0 - t * 3.2)) * 0.6 + n(vec2(uv.x * 11.0, uv.y * 8.0 - t * 5.0)) * 0.4;
          float w = (1.0 - uv.y) * 0.42 + 0.06;
          float d = abs(uv.x - 0.5 + (nz - 0.5) * 0.25 * uv.y);
          float f = smoothstep(w, w * 0.25, d) * smoothstep(1.0, 0.25, uv.y + nz * 0.35) * smoothstep(0.0, 0.08, uv.y);
          vec3 col = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.85, 0.45), smoothstep(0.2, 0.9, f));
          gl_FragColor = vec4(col * f * 2.2, f);
        }`,
    });
    this.fireU = fireU;
    SH.flames = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(26 - i * 4, 40 - i * 6), fireMat);
      m.position.set((i - 1) * 4, 17 - i * 2, (i - 1) * 3); m.renderOrder = 5;
      g.add(m); SH.flames.push(m);
    }
    const stoneM = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.9 });
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * Math.PI * 2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(4.2 + Math.random() * 1.6, 0), stoneM);
      st.position.set(Math.cos(a) * 17, 2, Math.sin(a) * 17); st.rotation.set(Math.random() * 3, Math.random() * 3, 0); st.scale.y = 0.7;
      st.castShadow = st.receiveShadow = true; g.add(st);
    }
    const logM = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9, emissive: 0x401000, emissiveIntensity: 0.6 });
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 26, 8), logM);
      l.rotation.set(Math.PI / 2 - 0.35, i / 4 * Math.PI * 2, 0, 'YXZ'); l.position.set(0, 5, 0); l.castShadow = true; g.add(l);
    }
    // braises
    const N = 70, ep = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) seed[i] = Math.random();
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(ep, 3)); eg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const em = new THREE.ShaderMaterial({
      uniforms: fireU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aSeed; uniform float uTime; varying float vA;
        void main(){ float t = fract(uTime * (0.25 + aSeed * 0.25) + aSeed * 7.0);
          vec3 p = vec3(sin(aSeed * 40.0 + t * 3.0) * (6.0 + 14.0 * t), 8.0 + t * 110.0, cos(aSeed * 31.0 + t * 2.0) * (6.0 + 14.0 * t));
          vA = (1.0 - t) * smoothstep(0.0, 0.1, t);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (2.5 + aSeed * 3.0) * 300.0 / -mv.z; }`,
      fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1.0, 0.55, 0.15) * 2.5 * vA * (1.0 - d * 2.0), 1.0); }',
    });
    const embers = new THREE.Points(eg, em); embers.frustumCulled = false; g.add(embers);
    this.campLight = new THREE.PointLight(0xff8a3a, 0, 520, 1.2);
    this.campLight.position.set(0, 26, 0); this.campLight.castShadow = false;
    g.add(this.campLight);
    // halo au sol
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const cg = c.getContext('2d'), gr = cg.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,170,90,0.9)'); gr.addColorStop(0.5, 'rgba(255,120,50,0.25)'); gr.addColorStop(1, 'rgba(255,100,40,0)');
    cg.fillStyle = gr; cg.fillRect(0, 0, 128, 128);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(240, 240).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    glow.position.y = 0.8; g.add(glow);
    g.visible = false;
    this.core.scene.add(g);
    SH.ped = g; SH.glow = glow;
    // décor d'appoint (modèles Blender) : souche, rondin, caisse, tonneau
    preloadProps().then(gl => {
      const add = (name, x, z, ry, sc = 1) => {
        const src = gl.scene.getObjectByName(name);
        if (!src) return;
        const o = src.clone(true);
        o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; const pm = this.props.mats[m.material.name] || this.props.material(m.material.name, m.material, name); m.material = pm; } });
        o.scale.setScalar(28.5 * sc); o.position.set(x, 0, z); o.rotation.y = ry;
        g.add(o);
      };
      add('log', -40, -34, 0.5, 0.9);
      add('stump', 46, -30, 0);
      add('crate', -62, 18, 0.4, 0.95);
      add('barrel', -86, -6, 0);
      add('tree', -150, -170, 0.7, 1.1);
      add('pine', 170, -230, 0, 1.2);
      add('rock', 120, -60, 1.2, 1.1);
    });
  }
  initDecor() {
    const types = ['walker', 'walker', 'crawler', 'brute', 'spitter', 'walker', 'crawler'];
    const SH = this.show;
    for (let i = 0; i < 22; i++) {
      const type = types[i % types.length];
      SH.decor.push({ id: i * 97 + 13, type, x: SH.x + (Math.random() - 0.5) * 1040, y: SH.z - 280 - Math.random() * 570, r: ZT[type].r * (0.8 + Math.random() * 0.45), ang: Math.random() * 6.28, walk: Math.random() * 4,
        spd: ZT[type].spd * 0.45, flash: 0, elite: i === 9, boss: false, dead: false, burn: 0 });
    }
  }
  updateDecor(dt) {
    const SH = this.show;
    for (const d of SH.decor) {
      d.x += Math.cos(d.ang) * d.spd * dt; d.y += Math.sin(d.ang) * d.spd * dt;
      d.walk += dt * d.spd / (d.r * 1.1);
      if (Math.random() < 0.004) d.ang += (Math.random() - 0.5) * 2;
      const lim = SH.z - 230 - d.r * 9;
      if (d.y > lim) { d.y = lim; d.ang = -Math.PI * (0.15 + Math.random() * 0.7); }
      else if (d.y < SH.z - 900) { d.y = SH.z - 900; d.ang = Math.PI * (0.15 + Math.random() * 0.7); }
      if (d.x - SH.x > 620) d.x -= 1240; else if (SH.x - d.x > 620) d.x += 1240;
    }
  }
  menuCamera(ts, dt) {
    const core = this.core, SH = this.show, cam = core.camera, W = core.W, H = core.H;
    const el = document.getElementById('charzone');
    if (el && this.overlay === 'home') {
      const r = el.getBoundingClientRect();
      if (r.height > 40 && r.width > 40) SH.rect = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, h: r.height };
    }
    const rc = SH.rect || { cx: W * 0.64, cy: H * 0.5, h: H * 0.6 };
    // le survivant (≈ 54 unités avec la tête) occupe 80 % de la hauteur de la zone, en entier
    const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const want = Math.max(80, rc.h * 0.8);
    const dist = clamp(56 * H / (2 * tanH * want), 70, 900), elv = 0.1, ty = 27;
    const px = SH.x + 26, pz = SH.z;
    core.camT.x = SH.x; core.camT.z = SH.z - 300;
    cam.position.set(px - Math.sin(0.18) * dist, ty + Math.sin(elv) * dist, pz + Math.cos(0.18) * dist);
    cam.lookAt(px, ty, pz);
    cam.setViewOffset(W, H, W / 2 - rc.cx, H / 2 - rc.cy, W, H);
    SH.off = true;
    SH.ped.visible = true; SH.ped.position.set(SH.x - 34, 0, SH.z - 6);
    // feu vivant
    this.fireU.uTime.value = ts;
    const flick = 0.85 + 0.15 * Math.sin(ts * 13) * Math.sin(ts * 7.3) + (Math.random() - 0.5) * 0.08;
    this.campLight.intensity = 26 * flick;
    for (const f of SH.flames) f.quaternion.copy(cam.quaternion);
    SH.glow.material.opacity = 0.55 * flick;
    const sv = this.survivors[0], sh = shipById(SURVIVOR);
    if (sv.look !== sh.id) { sv.setLook(sh.id); SH.spin = 1; }
    sv.setKit(sh.start);
    SH.spin = Math.max(0, SH.spin - (dt || 0.016) * 2.2);
    sv.showcase(ts, SH.spin, dt || 0.016);
    sv.root.position.set(px, 0, pz);
  }
}
export { fmtTime, shipById };
