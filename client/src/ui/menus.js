// Menus HTML. Tous les textes venant d'autres joueurs passent par esc() : aucune injection possible.
import { icon, flag, FLAGS } from './icons.js';
import { MAPS, PERMS, permCost, permCapped, INF, UPG, UPGS, EVOS, FILLERS, WEAPON_IDS, MAX_WEAPONS, ABIL, axpFor, levelReward, mapById, shipById, REVIVE_COST, REVIVE_GEMS } from '../../../shared/data.js';
import { persist, resetSave, sanitizeName, DEFAULT_KEYS, BASE_MAPS } from '../game/save.js';
import { PASS_TIERS, PASS_STEP, PASS_MISSION, passTier, claimable, claimTier, tierReward, rollSeason, seasonName, seasonLeft } from '../game/pass.js';
import { NEWS, unreadNews } from './news.js';
import { MISSION_T, mTarget, mReward, mValue, fmtTime, fmtNum } from '../game/progress.js';
import { keyLabel } from '../game/input.js';
import { rankOf } from '../../../shared/rating.js';

const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ord = n => n + (n === 1 ? 'er' : 'e');
const HOME_MODES = {
  solo: { name: 'Survie', icon: 'skull', desc: 'Tiens le plus longtemps possible face aux hordes.' },
  base: { name: 'Défense', icon: 'castle', desc: 'Protège le drapeau : bois, barricades et tourelles.' },
  multi: { name: 'En ligne', icon: 'globe', desc: 'Coop jusqu\'à 4, affrontement et classé.' },
};

export class Menus {
  constructor(app) {
    this.app = app;
    this.stripOpen = false; this.padSel = 0; this.settingsTab = 'jeu';
    this.buildStatic();
    // Petits sons d'interface
    document.addEventListener('pointerover', e => { const b = e.target.closest && e.target.closest('.btn, .mbtn, .tile, .card, .arrow, .sqbtn, .cur'); if (b && b !== this._hov) { this._hov = b; app.audio && app.audio.play('hover'); } });
    document.addEventListener('click', e => { if (e.target.closest && e.target.closest('button')) { app.audio.init(); } }, true);
  }
  get save() { return this.app.save; }
  buildStatic() {
    const a = this.app;
    const tile = (id, ic, t, badge) => { $(id).innerHTML = `<span class="ti">${icon(ic)}</span><span class="tl">${t}</span>${badge ? `<span class="badge" id="${badge}"></span>` : ''}`; };
    $('hCoins').innerHTML = `<span class="coin-c">${icon('coin')}</span><span id="mCoins">0</span><i class="plus">${icon('plus')}</i>`;
    $('hGems').innerHTML = `<span class="gem-c">${icon('gem')}</span><span id="mGems">0</span><i class="plus">${icon('plus')}</i>`;
    $('bNews').innerHTML = `${icon('newspaper')}<span class="badge" id="nBadge"></span>`;
    $('bSettings').innerHTML = icon('settings');
    tile('bShop', 'store', 'Boutique'); tile('bStats', 'chart-column', 'Stats');
    tile('bFriends', 'users', 'Amis', 'fBadge'); tile('bClub', 'shield', 'Club');
    $('bPass').innerHTML = `<span class="pi">${icon('ticket')}</span><span class="pt"><b>PASSE DE COMBAT</b><span class="pbar2"><i id="hPassBar"></i><span id="hPassT"></span></span></span><span class="badge" id="pBadge"></span>`;
    $('bMaps').innerHTML = `<span class="ki" id="hMapIc"></span><span class="kt"><small>Carte</small><b id="hMap"></b></span>`;
    $('bMode').innerHTML = `<span class="ki" id="hModeIc"></span><span class="kt"><small>Mode</small><b id="hMode"></b></span>`;
    $('bPlay').innerHTML = `<span class="mt">JOUER</span>`;
    $('pauseBtn').innerHTML = icon('pause');
    $('bPlay').onclick = () => this.play();
    $('bMode').onclick = () => this.open('pMode');
    $('bMaps').onclick = () => this.open('pMaps');
    $('bPass').onclick = () => this.open('pPass');
    $('bShop').onclick = () => this.open('pShop');
    $('bStats').onclick = () => this.open('pStats');
    $('bFriends').onclick = () => this.open('pFriends');
    $('bClub').onclick = () => this.open('pClub');
    $('bNews').onclick = () => this.open('pNews');
    $('bSettings').onclick = () => this.open('pSettings');
    $('hProfile').onclick = () => this.open('pAccount');
    $('hCoins').onclick = () => this.open('pShop');
    $('hGems').onclick = () => { this.open('pShop'); setTimeout(() => { const r = $('gemRow'); if (r && r.animate) r.animate([{ transform: 'scale(1.05)' }, { transform: 'none' }], { duration: 400, iterations: 2 }); }, 60); };
    $('pauseBtn').onclick = () => a.pause();
  }
  /** Bouton Jouer : lance le mode choisi. */
  play() {
    const a = this.app, m = this.save.mode;
    if (m === 'base') a.startBase();
    else if (m === 'multi') this.open('pMulti');
    else a.startLocal();
  }
  tryFullscreen() {
    if (!this.app.input.touch) return;
    // plein écran puis écran bloqué à l'horizontale (navigateurs qui le permettent : Android)
    const lock = () => { try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (e) { /* rien */ } };
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(lock, () => {});
      else lock();
    } catch (e) { /* rien */ }
  }
  toast(msg, ic = 'info', kind = '', action = null) {
    const box = $('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.innerHTML = `<span class="ti">${icon(ic)}</span><span></span>`;
    t.lastChild.textContent = msg;
    if (action) {
      const b = document.createElement('button');
      b.className = 'btn small primary'; b.textContent = action.label;
      b.onclick = () => { t.remove(); action.fn(); };
      t.classList.add('act'); t.appendChild(b);
    }
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, action ? 15000 : 3600);
  }
  panel(id) { return $(id).querySelector('.panel'); }
  head(title, ic) { return `<div class="ptitle">${ic ? `<span style="width:40px;height:40px;display:grid;place-items:center;background:var(--yellow);border:3px solid var(--ol);border-radius:12px">${icon(ic)}</span>` : ''}<h2>${title}</h2><button class="close" data-close aria-label="Fermer">${icon('x')}</button></div>`; }
  wireClose(id, fn) { for (const b of $(id).querySelectorAll('[data-close]')) b.onclick = fn || (() => this.back()); }
  open(id) {
    const a = this.app;
    a.audio.init(); a.audio.play('click');
    const fn = { pMaps: 'renderMaps', pMulti: 'renderMulti', pSettings: 'renderSettings', pCredits: 'renderCredits', pShop: 'renderShop', pAccount: 'renderAccount', pLobby: 'renderLobby',
      pMode: 'renderMode', pStats: 'renderStats', pNews: 'renderNews', pPass: 'renderPass', pFriends: 'renderFriends', pClub: 'renderClub' }[id];
    if (fn) this[fn]();
    a.setState(a.session && a.state === 'pause' ? 'pause' : 'menu', id);
    const first = $(id).querySelector('.panel button:not([data-close]), .panel input');
    if (first && !a.input.touch && a.input.pads.length) first.focus();
  }
  back() {
    const a = this.app;
    a.audio.play('click');
    if (a.session && a.state === 'pause') { this.openPause(!!a.session.net); return; }
    if (a.session && a.session.net && a.overlay === 'pSettings') { a.setState('play', null); return; }
    if (!a.session && a.net.room && a.overlay !== 'pLobby') { this.open('pLobby'); return; } // dans un salon : on y revient
    this.refreshHome();
    a.setState('menu', 'home');
  }

  /* ---------- Accueil ---------- */
  refreshHome() {
    const s = this.save, a = this.app, N = a.net;
    $('mCoins').textContent = fmtNum(s.coins); $('mGems').textContent = fmtNum(s.gems);
    $('hLvl').textContent = s.alvl;
    const need = axpFor(s.alvl);
    $('hXp').style.width = Math.round(Math.min(1, s.axp / need) * 100) + '%';
    $('hXpT').textContent = s.axp + ' / ' + need;
    const acc = N.account;
    $('hName').innerHTML = flag(s.flag) + ' ' + esc(acc ? acc.name : s.name);
    $('hAcc').className = 'acc-dot' + (acc ? ' on' : '');
    $('hAcc').title = acc ? 'Connecté à ton compte en ligne' : '';
    const m = mapById(a.mapFor(s.mode));
    $('hMapIc').innerHTML = icon(m.icon); $('hMap').textContent = m.name;
    const md = HOME_MODES[s.mode];
    $('hModeIc').innerHTML = icon(md.icon); $('hMode').textContent = md.name;
    $('bMaps').disabled = false;
    rollSeason(s);
    const P = s.pass, tier = passTier(P), full = tier >= PASS_TIERS;
    $('hPassBar').style.width = (full ? 100 : Math.round((P.pts % PASS_STEP) / PASS_STEP * 100)) + '%';
    $('hPassT').textContent = full ? 'Palier ' + tier + ' · terminé' : 'Palier ' + tier + ' · ' + (P.pts % PASS_STEP) + ' / ' + PASS_STEP;
    this.badge('pBadge', claimable(P).length);
    this.badge('nBadge', unreadNews(s.newsSeen));
    this.badge('fBadge', N.social ? N.social.incoming : 0);
  }
  badge(id, n) { const b = $(id); if (!b) return; b.textContent = n > 9 ? '9+' : n; b.style.display = n > 0 ? '' : 'none'; }
  /* ---------- Lieux ---------- */
  mapUnlocked(m) { const s = this.save; return !m.need || s.maps.includes(m.id) || (s.mapBest[m.need.map] || 0) >= m.need.t; }
  renderMaps() {
    const s = this.save, P = this.panel('pMaps');
    const base = s.mode === 'base';
    P.innerHTML = this.head('CARTES', 'map') + `<div class="grid" id="mapGrid"></div>
      <div class="btns"><button class="btn primary big" id="bGo">${icon('play')} JOUER</button></div>`;
    const g = $('mapGrid');
    for (const m of MAPS) {
      const un = this.mapUnlocked(m), sel = this.app.mapFor(s.mode) === m.id, noBase = base && !BASE_MAPS.includes(m.id);
      const b = document.createElement('button');
      b.className = 'tile' + (sel ? ' sel' : '') + (un && !noBase ? '' : ' locked');
      if (noBase) b.disabled = true;
      const st = noBase ? 'Pas en Défense de base' : un ? (sel ? icon('check') + ' Choisie' : 'Choisir') : `${icon('lock')} Survis ${fmtTime(m.need.t)} en ${mapById(m.need.map).name}<br>ou ${m.cost} ${icon('coin')}`;
      b.innerHTML = `<span class="ti">${icon(m.icon)}</span><b>${m.name}</b><span class="mult">Pièces ×${String(m.mult).replace('.', ',')}${un && s.mapBest[m.id] ? ' · record ' + fmtTime(s.mapBest[m.id]) : ''}</span><span class="st">${st}</span>`;
      b.onclick = () => {
        if (un) { s.map = m.id; persist(s); this.app.audio.play('click'); this.renderMaps(); this.refreshHome(); }
        else if (s.coins >= m.cost) { s.coins -= m.cost; s.maps.push(m.id); s.map = m.id; persist(s); this.app.audio.play('buy'); this.toast(m.name + ' débloqué !', 'lock-open', 'ok'); this.renderMaps(); this.refreshHome(); }
        else { this.app.audio.play('deny'); b.animate && b.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 200 }); }
      };
      g.appendChild(b);
    }
    $('bGo').onclick = () => this.play();
    this.wireClose('pMaps');
  }

  /* ---------- Multijoueur ---------- */
  renderMulti() {
    const a = this.app, N = a.net, P = this.panel('pMulti'), s = this.save;
    const st = N.status;
    if (st === 'unavailable') {
      P.innerHTML = this.head('MULTIJOUEUR', 'users') + `
        <div class="soon">${icon('hourglass')}<b>Bientôt disponible</b></div>
        <div class="btns"><button class="btn primary" id="goSolo">${icon('play')} Jouer en solo</button></div>`;
      $('goSolo').onclick = () => a.startLocal();
      this.wireClose('pMulti');
      return;
    }
    const stHtml = st === 'online' ? `<span class="netstate ok">${icon('wifi')} Connecté · ${N.online} joueur${N.online > 1 ? 's' : ''} en ligne</span>`
      : st === 'connecting' ? `<span class="netstate wait">${icon('loader-circle', 'spin')} Connexion au serveur…</span>`
      : `<span class="netstate bad">${icon('wifi-off')} Hors ligne</span> <button class="btn small" id="mRetry">${icon('refresh-cw')} Réessayer</button>`;
    const acc = N.account;
    const rk = acc ? rankOf(acc.mmr) : null;
    P.innerHTML = this.head('MULTIJOUEUR', 'users') + `<div id="multiBody"></div>`;
    const body = $('multiBody');
    {
      const rooms = N.rooms || [];
      body.innerHTML = `
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${stHtml}
          <span style="flex:1"></span>${acc ? `<span class="rank" style="background:${rk.color}">${icon('shield')} ${rk.name} · ${Math.round(acc.mmr)}</span> <b>${esc(acc.name)}</b>` : `<button class="btn small blue" id="mLogin">${icon('log-in')} Se connecter</button>`}</div>
        ${N.queue ? `<div class="mcard" style="margin-bottom:14px;align-items:center;text-align:center"><h3>${icon('loader-circle', 'spin')} Recherche de joueurs · ${N.queue.mode === 'versus' ? 'Classé' : 'Coop'}</h3><p>Temps d'attente : <b id="qTime">0:00</b> · ${N.queue.size || 1} joueur(s) dans la file${N.queue.mode === 'versus' ? ' · adversaires de niveau proche' : ''}</p><button class="btn" id="qCancel">${icon('x')} Annuler</button></div>` : ''}
        <div class="mgrid">
          <div class="mcard"><h3>${icon('swords')} Classé · Dernier Survivant</h3>
            <p>2 à 8 joueurs · le dernier debout gagne.</p>
            <button class="btn primary" id="qVersus" ${st !== 'online' || N.queue ? 'disabled' : ''}>${icon('target')} Trouver une partie classée</button></div>
          <div class="mcard"><h3>${icon('users')} Coop en ligne</h3>
            <p>Jusqu'à 4 joueurs.</p>
            <button class="btn primary" id="qCoop" ${st !== 'online' || N.queue ? 'disabled' : ''}>${icon('play')} Partie rapide</button></div>
          <div class="mcard"><h3>${icon('door-open')} Salon privé</h3>
            
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn small" id="cCoop" ${st !== 'online' ? 'disabled' : ''}>${icon('plus')} Coop</button>
              <button class="btn small" id="cVersus" ${st !== 'online' ? 'disabled' : ''}>${icon('plus')} Affrontement</button></div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><input class="codein" id="joinCode" maxlength="5" placeholder="CODE" autocomplete="off" spellcheck="false"><button class="btn small accent" id="bJoin" ${st !== 'online' ? 'disabled' : ''}>${icon('log-in')} Rejoindre</button></div></div>
        </div>
        <div class="stitle">${icon('list')} Salons publics <button class="btn small ghost" id="rRefresh">${icon('refresh-cw')}</button></div>
        <div class="rooms">${rooms.length ? rooms.map(r => `<div class="room">${icon(r.mode === 'versus' ? 'swords' : 'users')}<b>${esc(r.host)}</b><span class="muted">${r.mode === 'versus' ? 'Affrontement' : 'Coop'} · ${esc(mapById(r.map).name)}</span><span class="sp"></span><span>${r.n}/${r.max}</span><button class="btn small" data-join="${esc(r.code)}">Rejoindre</button></div>`).join('') : `<p class="muted" style="padding:6px">${st === 'online' ? 'Aucun salon public pour l\'instant. Crée le tien !' : 'Connecte-toi au serveur pour voir les salons.'}</p>`}</div>`;
      const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
      on('mRetry', () => { N.connect(true); this.renderMulti(); });
      on('mLogin', () => this.open('pAccount'));
      on('qVersus', () => { if (!N.account) { this.toast('Connecte-toi pour jouer en classé.', 'log-in', 'info'); this.open('pAccount'); return; } N.queueJoin('versus'); });
      on('qCoop', () => N.queueJoin('coop'));
      on('qCancel', () => N.queueLeave());
      on('cCoop', () => N.createRoom({ mode: 'coop', map: s.map, public: true }));
      on('cVersus', () => N.createRoom({ mode: 'versus', map: s.map, public: true }));
      on('bJoin', () => { const c = $('joinCode').value.trim().toUpperCase(); if (c.length >= 4) N.joinRoom(c); else this.toast('Entre le code du salon (5 caractères).', 'info', 'info'); });
      on('rRefresh', () => N.listRooms());
      for (const b of body.querySelectorAll('[data-join]')) b.onclick = () => N.joinRoom(b.dataset.join);
      if (st === 'off' || st === 'error') N.connect();
      else if (st === 'online' && !this._listedAt) { N.listRooms(); this._listedAt = 1; }
    }
    this.wireClose('pMulti');
  }
  joinFromLink(code) { const N = this.app.net; this.open('pMulti'); N.whenOnline(() => N.joinRoom(String(code).toUpperCase().slice(0, 5))); }
  renderLobby() {
    const a = this.app, N = a.net, R = N.room, P = this.panel('pLobby');
    if (!R) { P.innerHTML = this.head('SALON', 'door-open') + '<p class="sub">Aucun salon.</p>'; this.wireClose('pLobby', () => this.open('pMulti')); return; }
    const meP = R.players.find(p => p.id === N.myId);
    const host = meP && meP.host, allReady = R.players.every(p => p.ready || p.host);
    const minP = R.mode === 'versus' ? 2 : 1;
    const link = location.origin + location.pathname + '?room=' + R.code;
    P.innerHTML = this.head(R.mode === 'versus' ? (R.ranked ? 'PARTIE CLASSÉE' : 'AFFRONTEMENT') : 'COOP EN LIGNE', R.mode === 'versus' ? 'swords' : 'users') + `
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:space-between">
        ${R.ranked ? `<span class="netstate ok">${icon('target')} Partie trouvée</span>` : `<span class="codebig">${esc(R.code)}</span><button class="btn small" id="lCopy">${icon('copy')} Copier le lien</button>`}
        <span class="muted"><b>${esc(mapById(R.map).name)}</b> · ${R.players.length}/${R.max} joueurs ${R.public ? '· public' : '· privé'}</span>
      </div>
      ${R.countdown ? `<p class="tip">${icon('timer')} Début dans <b>${Math.ceil(R.countdown)}</b> s</p>` : ''}
      <div class="stitle">${icon('users')} Joueurs</div>
      <div class="plist">${R.players.map(p => { const rk = p.mmr ? rankOf(p.mmr) : null; return `<div class="pl"><span class="dot" style="background:${p.color}"></span><span class="nm">${flag(p.flag)} ${esc(p.name)}${p.host ? ' ' + icon('crown') : ''}${p.id === N.myId ? ' <span class="muted">(toi)</span>' : ''}</span>
        ${rk ? `<span class="rank" style="background:${rk.color}">${rk.name}</span>` : ''}<span class="muted">${esc(shipById(p.ship).name)}</span>${p.connected === false ? `<span class="ready">${icon('wifi-off')}</span>` : `<span class="ready ${p.ready || p.host ? 'ok' : ''}">${p.host ? 'Hôte' : p.ready ? 'Prêt' : 'Pas prêt'}</span>`}</div>`; }).join('')}</div>
      ${R.ranked ? '' : `<div class="btns">
        ${host ? `<button class="btn primary big" id="lStart" ${R.players.length >= minP && allReady ? '' : 'disabled'}>${icon('play')} LANCER</button>` : `<button class="btn ${meP && meP.ready ? '' : 'primary'} big" id="lReady">${meP && meP.ready ? icon('x') + ' Pas prêt' : icon('check') + ' Je suis prêt'}</button>`}
        ${N.account && R.players.length < R.max ? `<button class="btn" id="lInvite">${icon('user-plus')} Inviter des amis</button>` : ''}
        <button class="btn" id="lLeave">${icon('log-out')} Quitter</button></div>
        ${host && R.mode === 'versus' && R.players.length < 2 ? '<p class="tip">Il faut au moins 2 joueurs pour un affrontement.</p>' : ''}
        `}`;
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('lCopy', () => { navigator.clipboard && navigator.clipboard.writeText(link).then(() => this.toast('Lien copié : envoie-le à tes amis !', 'copy', 'ok'), () => this.toast('Code du salon : ' + R.code, 'info')); });
    on('lStart', () => N.startRoom());
    on('lReady', () => N.setReady(!(meP && meP.ready)));
    on('lLeave', () => { N.leaveRoom(); this.open('pMulti'); });
    on('lInvite', () => this.open('pFriends'));
    this.wireClose('pLobby', () => { N.leaveRoom(); this.open('pMulti'); });
  }

  /* ---------- Profil (niveau, pseudo) et compte en ligne ---------- */
  renderAccount() {
    const a = this.app, N = a.net, P = this.panel('pAccount'), acc = N.account, s = this.save;
    const need = axpFor(s.alvl);
    let rew = '';
    for (let l = s.alvl + 1; l <= s.alvl + 3; l++) { const r = levelReward(l); rew += `<span class="nextlv"><span class="shield sm">${l}</span>+${r.gems} ${icon('gem')} +${r.coins} ${icon('coin')}</span>`; }
    const head = this.head('PROFIL', 'user') + `
      <div class="pcard"><span class="shield">${s.alvl}</span><div class="pc-main">
        <div class="pc-name">${flag(s.flag)} <b>${esc(acc ? acc.name : s.name)}</b>${acc ? '' : `<button class="btn small" id="aEdit">${icon('pencil')} Modifier</button>`}</div>
        <div class="xpbar big"><i style="width:${Math.round(Math.min(1, s.axp / need) * 100)}%"></i><span>${s.axp} / ${need} XP</span></div></div></div>
      <div class="nextlvs">${rew}</div>
      <div class="stitle">${icon('globe')} Compte en ligne</div>`;
    if (N.status === 'unavailable') {
      P.innerHTML = head + `<div class="soon">${icon('hourglass')}<b>Bientôt disponible</b></div>`;
    } else if (!acc) {
      P.innerHTML = head + `
        <div class="tabs"><button class="tab ${this.accTab !== 'reg' ? 'on' : ''}" data-t="log">${icon('log-in')} Connexion</button><button class="tab ${this.accTab === 'reg' ? 'on' : ''}" data-t="reg">${icon('plus')} Créer un compte</button></div>
        <label class="srow"><span>${icon('user')} Pseudo</span><input type="text" id="aName" maxlength="16" autocomplete="username" spellcheck="false" value="${esc(sanitizeName(s.name))}"></label>
        <label class="srow"><span>${icon('lock')} Mot de passe</span><input type="text" id="aPass" maxlength="72" autocomplete="${this.accTab === 'reg' ? 'new-password' : 'current-password'}" style="-webkit-text-security:disc"></label>
        <p id="aErr" style="color:#b3202d;font-weight:700;min-height:1.2em;margin-top:6px"></p>
        <div class="btns"><button class="btn primary big" id="aGo">${this.accTab === 'reg' ? icon('plus') + ' Créer mon compte' : icon('log-in') + ' Se connecter'}</button></div>
        <p class="muted center" style="margin-top:12px;font-size:13px">${N.status === 'online' ? '' : 'Le serveur est injoignable pour le moment.'}</p>`;
      for (const t of P.querySelectorAll('.tab')) t.onclick = () => { this.accTab = t.dataset.t; this.renderAccount(); };
      $('aGo').onclick = async () => {
        const name = $('aName').value, pass = $('aPass').value;
        $('aGo').disabled = true;
        const r = this.accTab === 'reg' ? await N.register(name, pass) : await N.login(name, pass);
        if (!r.ok) { $('aErr').textContent = r.error || 'Échec.'; $('aGo').disabled = false; return; }
        this.toast('Bienvenue, ' + N.account.name + ' !', 'circle-check', 'ok');
        this.refreshHome(); this.renderAccount();
      };
    } else {
      const rk = rankOf(acc.mmr);
      P.innerHTML = head + `
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><span class="rank" style="background:${rk.color};font-size:18px">${icon('shield')} ${rk.name}</span><span class="muted">${Math.round(acc.mmr)} points</span></div>
        <div class="stats" style="margin-top:12px">
          ${this.stat('trophy', acc.wins, 'Victoires')}${this.stat('swords', acc.matches, 'Parties classées')}
          ${this.stat('medal', acc.matches ? Math.round(acc.wins / acc.matches * 100) + ' %' : '—', 'Taux de victoire')}${this.stat('zombie', fmtNum(acc.kills), 'Zombies')}
          ${this.stat('clock', fmtTime(acc.bestTime || 0), 'Plus longue survie')}${this.stat('award', acc.bestPlace ? ord(acc.bestPlace) : '—', 'Meilleure place')}</div>
        <div class="stitle">${icon('history')} Dernières parties</div>
        <div class="list" id="hist"><p class="muted">Chargement…</p></div>
        <div class="btns"><a class="btn" href="leaderboard.html" target="_blank" rel="noopener">${icon('chart-column')} Classement mondial</a><button class="btn danger" id="aOut">${icon('log-out')} Se déconnecter</button></div>`;
      $('aOut').onclick = () => { N.logout(); this.refreshHome(); this.renderAccount(); };
      N.history().then(h => {
        const el = $('hist'); if (!el) return;
        el.innerHTML = h && h.length ? h.map(m => `<div class="row"><span class="ri">${icon(m.place === 1 ? 'trophy' : 'swords')}</span><div class="rb"><div class="rt">${ord(m.place)} sur ${m.players} · ${esc(mapById(m.map).name)}</div><div class="rd">${new Date(m.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${m.kills} zombies · ${fmtTime(m.time)}</div></div><div class="rw" style="color:${m.delta >= 0 ? '#2f7d1c' : '#b3202d'}">${m.delta >= 0 ? '+' : ''}${Math.round(m.delta)}</div></div>`).join('') : '<p class="muted">Aucune partie classée pour l\'instant.</p>';
      });
    }
    const ed = $('aEdit');
    if (ed) ed.onclick = () => { this.settingsTab = 'jeu'; this.open('pSettings'); setTimeout(() => { const i = $('setName'); if (i) { i.focus(); i.select(); } }, 60); };
    this.wireClose('pAccount');
  }
  stat(ic, v, l) { return `<div class="stat"><div class="v">${icon(ic)}${esc(v)}</div><div class="l">${l}</div></div>`; }

  /* ---------- Paramètres ---------- */
  renderSettings() {
    const s = this.save, st = s.settings, P = this.panel('pSettings'), a = this.app, T = this.settingsTab;
    const tog = (k, label, ic) => `<div class="srow"><span>${icon(ic)} ${label}</span><button class="tog ${k === 'muted' ? (st.muted ? 'on' : '') : st[k] ? 'on' : ''}" data-k="${k}" aria-label="${label}"></button></div>`;
    const range = (k, label, ic) => `<div class="srow"><span>${icon(ic)} ${label}</span><span style="display:flex;align-items:center;gap:8px;flex:1;justify-content:flex-end"><input type="range" data-r="${k}" min="0" max="100" value="${Math.round(st[k] * 100)}"><span class="vv">${Math.round(st[k] * 100)} %</span></span></div>`;
    let body = '';
    if (T === 'jeu') body = `
      <label class="srow"><span>${icon('pencil')} Pseudo</span><input type="text" id="setName" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(s.name)}"></label>
      <div class="srow col"><span>${icon('flag')} Drapeau</span><div class="flags">${Object.keys(FLAGS).map(c => `<button class="flagb ${c === s.flag ? 'on' : ''}" data-f="${c}" title="${FLAGS[c].name}">${flag(c)}</button>`).join('')}</div></div>
      <div class="srow kbd-only"><span>${icon('crosshair')} Visée</span><div class="seg" id="setAim"><button data-v="auto" class="${st.aim === 'auto' ? 'on' : ''}">Automatique</button><button data-v="mouse" class="${st.aim === 'mouse' ? 'on' : ''}">Souris</button></div></div>
      ${tog('dmgNums', 'Chiffres de dégâts', 'sparkles')}${tog('shake', 'Tremblements d\'écran', 'zap')}${tog('vib', 'Vibrations (téléphone)', 'smartphone')}
      <div class="srow"><span>${icon('book-open')} Tutoriel</span><button class="btn small" id="setTuto">Le revoir</button></div>`;
    else if (T === 'gfx') body = `
      <div class="srow"><span>${icon('monitor')} Qualité</span><div class="seg" id="setQ">${[['auto', 'Auto'], ['low', 'Basse'], ['medium', 'Moyenne'], ['high', 'Haute'], ['ultra', 'Ultra']].map(([v, l]) => `<button data-v="${v}" class="${st.quality === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="srow"><span>${icon('moon')} Thème de l'interface</span><div class="seg" id="setTheme">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([v, l]) => `<button data-v="${v}" class="${(st.theme || 'auto') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="srow"><span>${icon('expand')} Taille de l'interface</span><span style="display:flex;align-items:center;gap:8px;flex:1;justify-content:flex-end"><input type="range" id="setUi" min="75" max="150" step="5" value="${Math.round(st.uiScale * 100)}"><span class="vv">${Math.round(st.uiScale * 100)} %</span></span></div>
      ${tog('fps', 'Afficher les FPS', 'gauge')}
      <div class="srow kbd-only"><span>${icon('maximize')} Plein écran</span><button class="btn small" id="setFs">${document.fullscreenElement ? 'Quitter' : 'Activer'}</button></div>`;
    else if (T === 'son') body = `${range('master', 'Volume général', 'volume-2')}${range('sfx', 'Effets', 'zap')}${range('music', 'Musique', 'radio')}${tog('muted', 'Couper le son', 'volume-x')}`;
    else if (T === 'ctrl') {
      const rows = [['up', 'Haut'], ['down', 'Bas'], ['left', 'Gauche'], ['right', 'Droite'], ['dash', 'Roulade'], ['nova', 'Méga-Bombe'], ['over', 'Rage'], ['hole', 'Tornade'], ['pause', 'Pause']];
      const kb = (k, l) => `<div class="srow"><span>${l}</span><span style="display:flex;gap:6px">${[0, 1].map(i => `<button class="keybtn" data-key="${k}" data-i="${i}">${esc(keyLabel(st.keys[k][i]))}</button>`).join('')}</span></div>`;
      body = `
        ${rows.map(([k, l]) => kb(k, l)).join('')}
        <div class="stitle">${icon('gamepad-2')} Manette</div><p class="muted" style="font-size:13px">Stick gauche : bouger · stick droit : viser · A : roulade · B : Méga-Bombe · X : rage · Y : tornade · Start : pause</p>
        <div class="btns"><button class="btn small" id="keyReset">${icon('refresh-cw')} Touches par défaut</button></div>`;
    } else body = `<div class="btns"><button class="btn danger" id="bReset">${icon('triangle-alert')} Effacer la sauvegarde locale</button></div>`;
    P.innerHTML = this.head('PARAMÈTRES', 'settings') + `<div class="tabs">${[['jeu', 'Jeu', 'gamepad-2'], ['gfx', 'Graphismes', 'monitor'], ['son', 'Son', 'volume-2'], ['ctrl', 'Contrôles', 'keyboard'], ['data', 'Données', 'info']].map(([k, l, ic]) => `<button class="tab ${T === k ? 'on' : ''}" data-t="${k}">${icon(ic)} ${l}</button>`).join('')}</div>${body}
      ${a.session ? '' : `<div class="btns"><button class="btn small ghost" id="bCredits">${icon('star')} Crédits</button></div>`}`;
    const cr = $('bCredits'); if (cr) cr.onclick = () => this.open('pCredits');
    for (const t of P.querySelectorAll('.tab')) t.onclick = () => { this.settingsTab = t.dataset.t; a.audio.play('click'); this.renderSettings(); };
    const save = () => persist(s);
    const nm = $('setName');
    if (nm) nm.oninput = () => { s.name = sanitizeName(nm.value) || 'Survivant'; save(); this.refreshHome(); a.net.updateProfile(); };
    for (const b of P.querySelectorAll('.flagb')) b.onclick = () => { s.flag = b.dataset.f; save(); a.audio.play('click'); this.renderSettings(); this.refreshHome(); a.net.updateProfile(); };
    for (const b of P.querySelectorAll('#setAim button')) b.onclick = () => { st.aim = b.dataset.v; save(); this.renderSettings(); };
    for (const b of P.querySelectorAll('#setQ button')) b.onclick = () => { st.quality = b.dataset.v; save(); a.applyQuality(); this.renderSettings(); };
    for (const b of P.querySelectorAll('#setTheme button')) b.onclick = () => { st.theme = b.dataset.v; save(); a.applyTheme(); a.audio.play('click'); this.renderSettings(); };
    for (const t of P.querySelectorAll('.tog')) t.onclick = () => {
      const k = t.dataset.k;
      if (k === 'muted') st.muted = !st.muted; else st[k] = !st[k];
      save(); a.audio.apply(); a.fx.dmgNums = st.dmgNums; a.fx.shakeOn = st.shake;
      if (k === 'vib' && st.vib) a.input.vibrate(30, true);
      a.audio.play('click'); this.renderSettings();
    };
    for (const r of P.querySelectorAll('[data-r]')) { r.oninput = () => { st[r.dataset.r] = r.value / 100; r.nextElementSibling.textContent = r.value + ' %'; a.audio.apply(); save(); }; r.onchange = () => a.audio.play('coin'); }
    const ui = $('setUi');
    if (ui) ui.oninput = () => { st.uiScale = ui.value / 100; ui.nextElementSibling.textContent = ui.value + ' %'; save(); a.resize(); };
    const fs = $('setFs');
    if (fs) fs.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); setTimeout(() => this.renderSettings(), 300); };
    const tu = $('setTuto');
    if (tu) tu.onclick = () => { s.tutorialDone = false; save(); this.toast('Le tutoriel s\'affichera à ta prochaine partie solo.', 'book-open', 'info'); };
    for (const b of P.querySelectorAll('.keybtn')) b.onclick = () => {
      b.classList.add('wait'); b.textContent = '…';
      a.input.capture = code => {
        if (code !== 'Escape') { const k = b.dataset.key, i = +b.dataset.i; const arr = st.keys[k].slice(); arr[i] = code; st.keys[k] = arr.filter(Boolean); save(); a.hud.keyLabels = a.keyLabels(); }
        this.renderSettings();
      };
    };
    const kr = $('keyReset');
    if (kr) kr.onclick = () => { st.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); save(); a.hud.keyLabels = a.keyLabels(); this.renderSettings(); };
    const rs = $('bReset');
    if (rs) rs.onclick = () => {
      if (!this._resetArm || performance.now() > this._resetArm) { this._resetArm = performance.now() + 3000; rs.innerHTML = icon('triangle-alert') + ' Sûr ? Clique encore pour TOUT effacer'; a.audio.play('deny'); return; }
      resetSave(); location.reload();
    };
    this.wireClose('pSettings');
  }

  /* ---------- Crédits ---------- */
  renderCredits() {
    const P = this.panel('pCredits');
    const goats = [['Maxime', '#4aa8ff'], ['Marquis', '#ff4f5e'], ['Hugo', '#6fd34a'], ['Gaston', '#ffcb3d']];
    P.innerHTML = this.head('CRÉDITS', 'star') + `
      <div class="goats-title">${icon('crown')}<span>LES 4 GOATS</span>${icon('crown')}</div>
      <div class="goats">${goats.map(([n, c], i) => `<div class="goat" style="--gc:${c};animation-delay:${i * 0.09}s"><div class="gav">${n[0]}</div><b>${n}</b><span class="gtag">${icon('crown')} GOAT</span></div>`).join('')}</div>
      <p class="legal">Moteur 3D Three.js (MIT) · icônes Lucide (ISC) · polices Lilita One et Inter (OFL)</p>`;
    this.wireClose('pCredits', () => this.open('pSettings'));
  }

  /* ---------- Mode de jeu ---------- */
  renderMode() {
    const s = this.save, P = this.panel('pMode');
    P.innerHTML = this.head('MODE DE JEU', 'gamepad-2') + `<div class="modegrid">${Object.entries(HOME_MODES).map(([k, m]) =>
      `<button class="modecard ${k}${s.mode === k ? ' sel' : ''}" data-mode="${k}"><span class="mi">${icon(m.icon)}</span><b>${m.name}</b><small>${m.desc}</small>${s.mode === k ? `<span class="st">${icon('check')} Choisi</span>` : ''}</button>`).join('')}</div>`;
    for (const b of P.querySelectorAll('[data-mode]')) b.onclick = () => { s.mode = b.dataset.mode; persist(s); this.back(); };
    this.wireClose('pMode');
  }

  /* ---------- Statistiques ---------- */
  renderStats() {
    const s = this.save, st = s.stats, P = this.panel('pStats'), N = this.app.net, acc = N.account;
    const h = Math.floor(st.time / 3600), mn = Math.floor(st.time % 3600 / 60);
    const total = h ? h + ' h ' + String(mn).padStart(2, '0') : mn + ' min';
    const maps = MAPS.filter(m => s.mapBest[m.id] > 0);
    let online = '';
    if (acc) {
      const rk = rankOf(acc.mmr);
      online = `<div class="stitle">${icon('globe')} En ligne · <span class="rank" style="background:${rk.color}">${icon('shield')} ${rk.name} · ${Math.round(acc.mmr)}</span></div>
        <div class="stats">${this.stat('trophy', acc.wins, 'Victoires')}${this.stat('swords', acc.matches, 'Parties classées')}${this.stat('medal', acc.matches ? Math.round(acc.wins / acc.matches * 100) + ' %' : '—', 'Taux de victoire')}</div>`;
    }
    P.innerHTML = this.head('STATISTIQUES', 'chart-column') + `
      <div class="stitle">${icon('gamepad-2')} Au total</div>
      <div class="stats s3">${this.stat('gamepad-2', fmtNum(s.runs + st.online), 'Parties')}${this.stat('hourglass', total, 'Temps survécu')}${this.stat('zombie', fmtNum(st.kills), 'Zombies éliminés')}
        ${this.stat('boss', fmtNum(st.boss), 'Mastodontes')}${this.stat('coin', fmtNum(st.coins), 'Pièces gagnées')}${this.stat('scroll-text', fmtNum(st.missions), 'Missions')}</div>
      <div class="stitle">${icon('trophy')} Records</div>
      <div class="stats s3">${this.stat('clock', fmtTime(s.best), 'Survie')}${this.stat('zombie', fmtNum(s.bestKills), 'Zombies en une partie')}${this.stat('flame', s.bestCombo, 'Combo')}
        ${this.stat('star', s.bestLvl, 'Niveau en partie')}${this.stat('flag', Math.max(0, s.bestWave - 1), 'Vagues (défense)')}${this.stat('shield', s.alvl, 'Niveau de compte')}</div>
      ${maps.length ? `<div class="stitle">${icon('map')} Par carte</div><div class="list">${maps.map(m => `<div class="row"><span class="ri">${icon(m.icon)}</span><div class="rb"><div class="rt">${m.name}</div></div><div class="rw">${icon('trophy')} ${fmtTime(s.mapBest[m.id])}</div></div>`).join('')}</div>` : ''}
      ${online}`;
    this.wireClose('pStats');
  }

  /* ---------- Nouveautés ---------- */
  renderNews() {
    const s = this.save, P = this.panel('pNews'), unread = unreadNews(s.newsSeen);
    const date = d => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    P.innerHTML = this.head('NOUVEAUTÉS', 'newspaper') + `<div class="news">${NEWS.map((n, i) => `
      <article class="nitem${i < unread ? ' unread' : ''}"><div class="nh"><span class="ri">${icon(n.icon)}</span><div><b>${n.title}</b><small>${date(n.date)}</small></div>${i < unread ? '<span class="ntag">Nouveau</span>' : ''}</div>
      <ul>${n.items.map(t => `<li>${t}</li>`).join('')}</ul></article>`).join('')}</div>`;
    if (NEWS.length && s.newsSeen !== NEWS[0].id) { s.newsSeen = NEWS[0].id; persist(s); }
    this.wireClose('pNews');
  }

  /* ---------- Passe de combat ---------- */
  renderPass() {
    const s = this.save, P = this.panel('pPass'), a = this.app;
    rollSeason(s);
    const ps = s.pass, tier = passTier(ps), cl = claimable(ps), T = this.passTab || 'tiers';
    const days = Math.max(1, Math.ceil(seasonLeft() / 86400000));
    const into = tier >= PASS_TIERS ? PASS_STEP : ps.pts % PASS_STEP;
    let body;
    if (T === 'tiers') {
      body = `<div class="ptrack" id="pTrack">${Array.from({ length: PASS_TIERS }, (_, k) => {
        const i = k + 1, r = tierReward(i), got = ps.claimed.includes(i), ready = i <= tier && !got;
        return `<div class="ptier${got ? ' got' : ready ? ' ready' : i > tier ? ' lock' : ''}${i % 10 === 0 ? ' big' : ''}"><span class="pn">${i}</span>
          <div class="prw">${r.coins ? `<span class="coin-c">${icon('coin')}</span><b>${r.coins}</b>` : ''}${r.gems ? `<span class="gem-c">${icon('gem')}</span><b>${r.gems}</b>` : ''}</div>
          ${got ? `<span class="pst">${icon('check')}</span>` : ready ? `<button class="btn small primary" data-claim="${i}">Prendre</button>` : `<span class="pst">${icon('lock')}</span>`}</div>`;
      }).join('')}</div>
      <div class="btns">${cl.length > 1 ? `<button class="btn primary" id="pAll">${icon('gift')} Tout récupérer (${cl.length})</button>` : ''}</div>`;
    } else {
      body = `<p class="sub" style="margin:2px 0 10px">${icon('ticket')} +${PASS_MISSION} points par mission · ${icon('flame')} série ${s.streak || 1} jour${(s.streak || 1) > 1 ? 's' : ''}</p><div class="list">${this.missionsHTML(false)}</div>`;
    }
    P.innerHTML = this.head('PASSE DE COMBAT', 'ticket') + `
      <div class="phead"><div class="ptier-now"><span>PALIER</span><b>${tier}</b></div>
        <div class="pinfo"><b>${seasonName(ps.season)}</b><small>${icon('calendar')} Fin dans ${days} jour${days > 1 ? 's' : ''}</small>
          <div class="xpbar big"><i style="width:${Math.round(into / PASS_STEP * 100)}%"></i><span>${tier >= PASS_TIERS ? 'Passe terminé !' : into + ' / ' + PASS_STEP}</span></div></div></div>
      <div class="tabs"><button class="tab ${T === 'tiers' ? 'on' : ''}" data-t="tiers">${icon('gift')} Récompenses</button><button class="tab ${T === 'quests' ? 'on' : ''}" data-t="quests">${icon('scroll-text')} Missions</button></div>
      ${body}`;
    for (const t of P.querySelectorAll('.tab')) t.onclick = () => { this.passTab = t.dataset.t; a.audio.play('click'); this.renderPass(); };
    const take = list => {
      let c = 0, g = 0;
      for (const i of list) { const r = claimTier(s, i); if (r) { c += r.coins; g += r.gems; } }
      if (!c && !g) return;
      persist(s); a.audio.play('chest');
      this.toast([c ? '+' + c + ' pièces' : '', g ? '+' + g + ' gemmes' : ''].filter(Boolean).join(' · '), 'gift', 'gem');
      this.renderPass(); this.refreshHome();
    };
    for (const b of P.querySelectorAll('[data-claim]')) b.onclick = () => take([+b.dataset.claim]);
    const all = $('pAll'); if (all) all.onclick = () => take(claimable(s.pass));
    const tr = $('pTrack');
    if (tr) { const cur = tr.children[Math.max(0, Math.min(PASS_TIERS - 1, (cl[0] || tier + 1) - 1))]; if (cur) tr.scrollLeft = cur.offsetLeft - tr.clientWidth / 2 + cur.offsetWidth / 2; }
    this.wireClose('pPass');
  }

  /* ---------- Amis et club (serveur en ligne + compte) ---------- */
  socialState() { const N = this.app.net; return N.status === 'unavailable' ? 'off' : N.account ? 'ok' : 'anon'; }
  /** Écran d'attente commun : serveur absent ou pas connecté. Renvoie true si le panneau est déjà rempli. */
  socialGate(id, title, ic) {
    const P = this.panel(id), st = this.socialState();
    this._socialSt = st;
    if (st === 'ok') return false;
    P.innerHTML = this.head(title, ic) + (st === 'off'
      ? `<div class="soon">${icon('hourglass')}<b>Bientôt disponible</b></div>`
      : `<p class="sub">Connecte-toi à ton compte en ligne pour ajouter des amis et rejoindre un club.</p><div class="btns"><button class="btn primary" id="sLogin">${icon('log-in')} Se connecter</button></div>`);
    const b = $('sLogin'); if (b) b.onclick = () => this.open('pAccount');
    this.wireSocialClose(id);
    return true;
  }
  refreshSocial() { if (this.socialState() !== this._socialSt) { if (this.app.overlay === 'pFriends') this.renderFriends(); else this.renderClub(); } }
  wireSocialClose(id) { this.wireClose(id, () => { if (this.app.net.room) this.open('pLobby'); else this.back(); }); }
  where(p) {
    const t = { menu: 'En ligne', lobby: 'Dans un salon', game: 'En partie', off: 'Hors ligne' }[p.where] || 'Hors ligne';
    return `<span class="pres ${p.where}"></span>${t}`;
  }
  /** Bouton à double clic pour les actions qui retirent quelque chose. */
  confirmBtn(b, label, fn) {
    b.onclick = () => {
      if (b.dataset.arm && performance.now() < +b.dataset.arm) { fn(); return; }
      b.dataset.arm = performance.now() + 3000; b.innerHTML = icon('triangle-alert') + ' ' + label; this.app.audio.play('deny');
    };
  }
  playerActs(p) {
    const N = this.app.net, out = [];
    if (p.room && (!N.room || N.room.code !== p.room)) out.push(`<button class="btn small blue" data-joinf="${esc(p.room)}">${icon('log-in')} Rejoindre</button>`);
    if (N.room && p.on && p.where !== 'game' && (!p.room || p.room !== N.room.code)) out.push(`<button class="btn small" data-inv="${esc(p.id)}">${icon('send')} Inviter</button>`);
    return out.join('');
  }
  wirePlayerActs(P) {
    const N = this.app.net;
    for (const b of P.querySelectorAll('[data-joinf]')) b.onclick = () => N.acceptInvite(b.dataset.joinf);
    for (const b of P.querySelectorAll('[data-inv]')) b.onclick = () => { b.disabled = true; N.invite(b.dataset.inv); };
  }
  personRow(p, acts, extra = '') {
    const rk = rankOf(p.mmr);
    return `<div class="row prow"><span class="ri">${flag(p.flag)}</span><div class="rb"><div class="rt">${extra}${esc(p.name)}</div><div class="rd">${this.where(p)} · <span style="color:${rk.color}">${rk.name}</span></div></div><div class="ract">${acts}</div></div>`;
  }
  async renderFriends() {
    if (this.socialGate('pFriends', 'AMIS', 'users')) return;
    const a = this.app, N = a.net, P = this.panel('pFriends');
    if (!this._fKeep) P.innerHTML = this.head('AMIS', 'users') + `
      <form class="addrow" id="fForm"><input id="fName" maxlength="16" placeholder="Pseudo du joueur" autocomplete="off" spellcheck="false"><button class="btn primary small" type="submit">${icon('user-plus')} Ajouter</button></form>
      <p class="ferr" id="fErr"></p><div id="fList"><p class="muted">Chargement…</p></div>`;
    this._fKeep = false;
    this.wireSocialClose('pFriends');
    $('fForm').onsubmit = async e => {
      e.preventDefault();
      const name = $('fName').value.trim(); if (!name) return;
      const r = await N.friendAdd(name);
      if (!r.ok) { $('fErr').textContent = r.error; a.audio.play('deny'); return; }
      $('fErr').textContent = ''; $('fName').value = '';
      this.toast(r.status === 'friends' ? `${r.name} et toi êtes amis !` : `Demande envoyée à ${r.name}`, 'user-plus', 'ok');
      this._fKeep = true; this.renderFriends();
    };
    const r = await N.friends();
    const L = $('fList');
    if (!L || a.overlay !== 'pFriends') return;
    if (!r.ok) { L.innerHTML = `<p class="ferr">${esc(r.error)}</p>`; return; }
    const sec = (ic, t, list, row) => list.length ? `<div class="stitle">${icon(ic)} ${t} · ${list.length}</div><div class="list">${list.map(row).join('')}</div>` : '';
    L.innerHTML = sec('mail', 'Demandes reçues', r.incoming, p => this.personRow(p, `<button class="btn small primary" data-acc="${esc(p.id)}">${icon('user-check')} Accepter</button><button class="btn small" data-del="${esc(p.id)}" aria-label="Refuser">${icon('x')}</button>`))
      + (r.friends.length ? sec('users', 'Amis', r.friends, p => this.personRow(p, this.playerActs(p) + `<button class="btn small ghost" data-rm="${esc(p.id)}" aria-label="Retirer">${icon('user-x')}</button>`))
        : `<p class="muted" style="margin-top:12px">Pas encore d'amis : ajoute-les avec leur pseudo de compte.</p>`)
      + sec('send', 'Demandes envoyées', r.outgoing, p => this.personRow(p, `<button class="btn small" data-del="${esc(p.id)}">${icon('x')} Annuler</button>`));
    const reload = () => { this._fKeep = true; this.renderFriends(); };
    for (const b of L.querySelectorAll('[data-acc]')) b.onclick = async () => { b.disabled = true; const x = await N.friendAccept(b.dataset.acc); if (!x.ok) this.toast(x.error, 'triangle-alert', 'bad'); reload(); };
    for (const b of L.querySelectorAll('[data-del]')) b.onclick = async () => { b.disabled = true; await N.friendRemove(b.dataset.del); reload(); };
    for (const b of L.querySelectorAll('[data-rm]')) this.confirmBtn(b, 'Retirer ?', async () => { await N.friendRemove(b.dataset.rm); reload(); });
    this.wirePlayerActs(L);
  }
  async renderClub() {
    if (this.socialGate('pClub', 'CLUB', 'shield')) return;
    const a = this.app, N = a.net, P = this.panel('pClub');
    if (!P.querySelector('.clubcard, #cQ')) { P.innerHTML = this.head('CLUB', 'shield') + `<p class="muted">Chargement…</p>`; this.wireSocialClose('pClub'); }
    const r = await N.club();
    if (a.overlay !== 'pClub') return;
    if (!r.ok) { P.innerHTML = this.head('CLUB', 'shield') + `<p class="ferr">${esc(r.error)}</p>`; this.wireSocialClose('pClub'); return; }
    const c = r.club;
    if (c) {
      const me = N.account.id, chief = c.owner === me;
      P.innerHTML = this.head('CLUB', 'shield') + `
        <div class="clubcard"><span class="cbadge">${icon('shield')}</span><div><b>${esc(c.name)}</b>${c.desc ? `<p>${esc(c.desc)}</p>` : ''}<small>${icon('users')} ${c.members.length} / ${c.max} membres · ${c.members.filter(m => m.on).length} en ligne</small></div></div>
        <div class="list" id="cList">${c.members.map(m => this.personRow(m, (m.id === me ? '' : this.playerActs(m)) + (chief && m.id !== me ? `<button class="btn small ghost" data-kick="${esc(m.id)}" aria-label="Exclure">${icon('user-minus')}</button>` : ''),
          m.role === 'owner' ? `<span class="crown" title="Chef du club">${icon('crown')}</span>` : '')).join('')}</div>
        <div class="btns"><button class="btn danger small" id="cLeave">${icon('log-out')} Quitter le club</button></div>`;
      for (const b of P.querySelectorAll('[data-kick]')) this.confirmBtn(b, 'Exclure ?', async () => { const x = await N.clubKick(b.dataset.kick); if (!x.ok) this.toast(x.error, 'triangle-alert', 'bad'); this.renderClub(); });
      this.confirmBtn($('cLeave'), chief && c.members.length > 1 ? 'Sûr ? Le plus ancien membre deviendra chef' : 'Sûr ? Clique encore', async () => { const x = await N.clubLeave(); if (!x.ok) this.toast(x.error, 'triangle-alert', 'bad'); this.renderClub(); });
      this.wirePlayerActs(P);
    } else {
      P.innerHTML = this.head('CLUB', 'shield') + `
        <div class="stitle">${icon('search')} Rejoindre un club</div>
        <form class="addrow" id="cSearch"><input id="cQ" maxlength="20" placeholder="Nom du club" autocomplete="off" spellcheck="false" value="${esc(this._clubQ || '')}"><button class="btn small" type="submit">${icon('search')} Chercher</button></form>
        <div class="list" id="cRes"><p class="muted">Chargement…</p></div>
        <div class="stitle">${icon('plus')} Créer un club</div>
        <form class="cform" id="cNew"><input id="cName" maxlength="20" placeholder="Nom (3 à 20 caractères)" autocomplete="off" spellcheck="false"><input id="cDesc" maxlength="80" placeholder="Description (facultatif)" autocomplete="off"><button class="btn primary small" type="submit">${icon('shield')} Créer</button></form>
        <p class="ferr" id="cErr"></p>`;
      const search = async () => {
        this._clubQ = $('cQ').value.trim();
        const x = await N.clubs(this._clubQ), R = $('cRes');
        if (!R || a.overlay !== 'pClub') return;
        if (!x.ok) { R.innerHTML = `<p class="ferr">${esc(x.error)}</p>`; return; }
        R.innerHTML = x.clubs.length ? x.clubs.map(k => `<div class="row prow"><span class="ri">${icon('shield')}</span><div class="rb"><div class="rt">${esc(k.name)}</div><div class="rd">${k.n} / ${k.max} membres${k.desc ? ' · ' + esc(k.desc) : ''}</div></div><div class="ract"><button class="btn small primary" data-cj="${esc(k.id)}" ${k.n >= k.max ? 'disabled' : ''}>${k.n >= k.max ? 'Complet' : icon('log-in') + ' Rejoindre'}</button></div></div>`).join('')
          : `<p class="muted">${this._clubQ ? 'Aucun club trouvé.' : 'Aucun club pour l\'instant : crée le premier !'}</p>`;
        for (const b of R.querySelectorAll('[data-cj]')) b.onclick = async () => { b.disabled = true; const y = await N.clubJoin(b.dataset.cj); if (!y.ok) { this.toast(y.error, 'triangle-alert', 'bad'); b.disabled = false; return; } this.toast('Bienvenue dans le club !', 'shield', 'ok'); this.renderClub(); };
      };
      $('cSearch').onsubmit = e => { e.preventDefault(); search(); };
      $('cNew').onsubmit = async e => {
        e.preventDefault();
        const x = await N.clubCreate($('cName').value, $('cDesc').value);
        if (!x.ok) { $('cErr').textContent = x.error; a.audio.play('deny'); return; }
        this.toast('Club créé !', 'shield', 'ok'); a.audio.play('chest'); this.renderClub();
      };
      search();
    }
    this.wireSocialClose('pClub');
  }

  /* ---------- Missions ---------- */
  missionsHTML(live) {
    const a = this.app, s = this.save, w = live && a.session ? a.session.view : null, p = w ? w.playerById(a.me) : null;
    return s.missions.map(m => {
      const target = mTarget(m.k, m.tier), pct = live && p ? Math.round(Math.min(1, mValue(m.k, w, p) / target) * 100) : 0;
      const extra = m.lock ? `<div class="new">${icon('sparkles')} Nouvelle · dès la prochaine partie</div>` : live ? `<div class="pbar"><i style="width:${pct}%"></i></div>` : '';
      return `<div class="row"><span class="ri">${icon('target')}</span><div class="rb"><div class="rd" style="color:var(--txt);font-size:14px">${MISSION_T[m.k].txt(target)}</div>${extra}</div><div class="rw"><span style="color:#c98a00">+${mReward(m.tier)} ${icon('coin')}</span><span style="color:#8a4fff;font-size:13px">+1 ${icon('gem')}</span></div></div>`;
    }).join('');
  }

  /* ---------- Boutique ---------- */
  renderShop() {
    const s = this.save, P = this.panel('pShop');
    P.innerHTML = this.head('BOUTIQUE', 'store') + `<p class="sub"><b style="color:#c98a00">${icon('coin')} ${s.coins}</b> · <b style="color:#8a4fff">${icon('gem')} ${s.gems}</b></p><div class="list" id="shopList" style="margin-top:12px"></div>`;
    const list = $('shopList');
    const ex = document.createElement('div');
    ex.className = 'row gemrow'; ex.id = 'gemRow';
    ex.innerHTML = `<span class="ri">${icon('gem')}</span><div class="rb"><div class="rt">Échange de gemmes</div><div class="rd">3 gemmes pour 500 pièces</div></div>`;
    const gb = document.createElement('button'); gb.className = 'btn small accent buy'; gb.innerHTML = '500 ' + icon('coin'); gb.disabled = s.coins < 500;
    gb.onclick = () => { if (s.coins < 500) return; s.coins -= 500; s.gems += 3; persist(s); this.app.audio.play('chest'); this.toast('+3 gemmes !', 'gem', 'gem'); this.renderShop(); this.refreshHome(); };
    ex.appendChild(gb); list.appendChild(ex);
    for (const pp of PERMS) {
      // au-delà du maximum : niveaux « étoile » sans fin (moitié de l'effet)
      const l = s.perm[pp.id] || 0, maxed = permCapped(pp, l), cost = permCost(pp, l), stars = Math.max(0, l - pp.max);
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<span class="ri">${icon(pp.icon)}</span><div class="rb"><div class="rt">${pp.name}${stars ? ` <span class="rar inf">${icon('star')} ${stars}</span>` : ''}</div><div class="rd">${pp.desc}${l >= pp.max && !maxed ? ' · ×½ au-delà du max' : ''}</div><div class="pips">${Array.from({ length: pp.max }, (_, i) => `<span class="pip${i < l ? ' on' : ''}"></span>`).join('')}</div></div>`;
      const b = document.createElement('button');
      b.className = 'btn small buy'; b.innerHTML = maxed ? 'MAX' : cost + ' ' + icon('coin'); b.disabled = maxed || s.coins < cost;
      b.onclick = () => { const c = permCost(pp, s.perm[pp.id] || 0); if (permCapped(pp, s.perm[pp.id] || 0) || s.coins < c) return; s.coins -= c; s.perm[pp.id] = (s.perm[pp.id] || 0) + 1; persist(s); this.app.audio.play('buy'); this.renderShop(); this.refreshHome(); };
      row.appendChild(b); list.appendChild(row);
    }
    this.wireClose('pShop', () => { if (this._shopFromOver) { this._shopFromOver = false; this.app.setState('over', 'pOver'); } else this.back(); });
  }

  /* ---------- Montée de niveau ---------- */
  cardHTML(p, opt, i) {
    let o, tag, body, cls;
    if (opt.kind === 'evo') {
      o = { icon: UPG[opt.id].icon, name: EVOS[opt.id].name };
      tag = 'ÉVOLUTION · ' + UPG[opt.id].name + ' MAX + ' + UPG[EVOS[opt.id].need].name; body = EVOS[opt.id].info; cls = 'evo';
    } else if (opt.kind === 'filler') {
      o = FILLERS.find(f => f.id === opt.id); tag = 'BONUS'; body = o.info; cls = 'filler';
    } else if (opt.kind === 'inf') {
      o = INF[opt.id]; const n = (p.inf && p.inf[opt.id]) || 0;
      tag = `SANS LIMITE · NIV. ${n} → ${n + 1}`; body = o.info; cls = 'bonus inf';
    } else {
      o = UPG[opt.id];
      const l = p.up[o.id] || 0, nl = l + opt.gain, nW = WEAPON_IDS.filter(w => p.up[w]).length;
      cls = (o.weapon ? 'weapon' : 'bonus') + (opt.rar ? ' ' + opt.rar : '');
      if (l === 0) {
        tag = 'NOUVEAU · ' + (o.weapon ? 'ARME ' + (nW + 1) + '/' + MAX_WEAPONS : 'BONUS') + (opt.gain > 1 ? ' · NIV. ' + nl : '');
        body = o.info + '<br>' + Object.entries(o.show(nl)).map(([k, v]) => `${k} : <b>${v}</b>`).join('<br>');
      } else {
        tag = `NIV. ${l} → ${nl}` + (nl >= o.max ? ' (MAX)' : '');
        const A = o.show(l), B = o.show(nl);
        body = Object.keys(B).filter(k => String(A[k]) !== String(B[k])).map(k => `${k} : ${A[k]} → <b>${B[k]}</b>`).join('<br>');
      }
      if (o.id === 'heart') body += '<br>Soigne ' + 25 * opt.gain + ' PV';
      if (o.weapon && EVOS[o.id] && !p.evo[o.id]) body += `<div class="c-evo">${icon('sparkles')} Au max + ${UPG[EVOS[o.id].need].name} → ${EVOS[o.id].name}</div>`;
      else if (!o.weapon) { const w = Object.keys(EVOS).find(k => EVOS[k].need === o.id && p.up[k] && !p.evo[k]); if (w) body += `<div class="c-evo">${icon('sparkles')} Débloque l'évolution : ${EVOS[w].name}</div>`; }
    }
    const rar = opt.rar === 'inf' ? `<span class="rar inf">${icon('star')} INFINI</span>` : opt.rar === 'evo' ? '<span class="rar evo">ÉVOLUTION</span>' : opt.rar === 'epic' ? '<span class="rar epic">ÉPIQUE ×3</span>' : opt.rar === 'rare' ? '<span class="rar rare">RARE ×2</span>' : '';
    return { cls, html: `<div class="c-top"><span class="c-ico">${icon(o.icon)}</span><div><div class="c-name">${o.name}</div>${rar}</div><span class="c-key">${i + 1}</span></div><div class="c-tag">${tag}</div><div class="c-desc">${body}</div>` };
  }
  openLevelUp(p) {
    const a = this.app, P = this.panel('pLevel');
    this.lvPlayer = p.id; this.padSel = 0;
    a.audio.play(p.optsFromChest ? 'chest' : 'levelup');
    if (p.opts.some(o => o.rar)) setTimeout(() => a.audio.play('rare'), 150);
    P.innerHTML = `<div class="ptitle"><h2>${p.optsFromChest ? 'RAVITAILLEMENT' : 'NIVEAU ' + p.lvl}</h2></div>
      <div class="cards" id="cards"></div>
      <div class="center"><button class="btn small" id="bReroll" ${p.rerolls > 0 ? '' : 'disabled'}>${icon('dice-5')} Relancer (${p.rerolls})</button></div>`;
    const cards = $('cards');
    p.opts.forEach((opt, i) => {
      const c = this.cardHTML(p, opt, i);
      const b = document.createElement('button');
      b.className = 'card ' + c.cls; b.style.animationDelay = i * 0.07 + 's'; b.innerHTML = c.html;
      b.onclick = () => this.choose(i);
      cards.appendChild(b);
    });
    $('bReroll').onclick = () => { if (a.session.reroll(p.id)) { a.audio.play('click'); this.openLevelUp(p); } };
    this.lvLock = performance.now() + 250;
    a.setState('levelup', 'pLevel');
    this.markPad();
  }
  markPad() { const c = $('cards'); if (!c) return; [...c.children].forEach((el, i) => el.classList.toggle('padsel', this.app.input.pads.length > 0 && i === this.padSel)); }
  choose(i) {
    const a = this.app;
    if (a.state !== 'levelup' || performance.now() < this.lvLock) return;
    if (!a.session.choose(this.lvPlayer, i)) return;
    a.audio.play('click');
    const next = a.session.needsChoice();
    if (next) this.openLevelUp(next); else a.setState('play', null);
  }
  // En ligne : bandeau non bloquant, la partie continue
  updateLevelStrip(me) {
    const el = $('lvStrip');
    const has = me && me.opts && me.opts.length && this.app.state === 'play';
    const key = has ? me.opts.map(o => o.kind + o.id + o.gain).join(',') : '';
    if (key === this._stripKey) return;
    this._stripKey = key;
    if (!has) { this.closeLevelStrip(); return; }
    el.innerHTML = '';
    me.opts.forEach((opt, i) => {
      const c = this.cardHTML(me, opt, i);
      const b = document.createElement('button');
      b.className = 'card ' + c.cls; b.innerHTML = c.html; b.onclick = () => this.app.net.choose(i);
      el.appendChild(b);
    });
    el.classList.add('on'); this.stripOpen = true;
  }
  closeLevelStrip() { const el = $('lvStrip'); el.classList.remove('on'); el.innerHTML = ''; this.stripOpen = false; this._stripKey = ''; }

  /* ---------- Pause, seconde chance, fin de partie ---------- */
  openPause(online) {
    const a = this.app, P = this.panel('pPause'), view = a.session.view, p = view.playerById(a.me);
    if (!p) return;
    const K = this.save.settings.keys;
    const pips = (l, max) => `<span class="lvpips">${Array.from({ length: max }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</span>`;
    const weapons = WEAPON_IDS.filter(w => p.up[w]);
    const slots = [];
    for (let i = 0; i < MAX_WEAPONS; i++) {
      const id = weapons[i];
      if (!id) { slots.push(`<div class="wslot empty"><span class="wi">${icon('plus')}</span><div><b>Libre</b></div></div>`); continue; }
      const u = UPG[id], l = p.up[id], evo = p.evo[id], ev = EVOS[id];
      const hint = evo ? `<small class="evo-ok">${icon('sparkles')} Évolution : ${ev.info}</small>`
        : l >= u.max ? `<small>${(p.up[ev.need] || 0) > 0 ? icon('sparkles') + ' Évolution au prochain niveau' : 'Évolue avec ' + UPG[ev.need].name}</small>`
        : '';
      slots.push(`<div class="wslot ${evo ? 'evo' : l >= u.max ? 'max' : ''}"><span class="wi">${icon(u.icon)}</span><div class="wb"><b>${evo ? ev.name : u.name}${evo ? ' <span class="rar evo">ÉVOLUÉE</span>' : l >= u.max ? ' <span class="rar epic">MAX</span>' : ''}</b>${pips(l, u.max)}${hint}</div></div>`);
    }
    const passives = UPGS.filter(u => !u.weapon && p.up[u.id]);
    const modeName = view.mode === 'versus' ? 'Classé' : view.mode === 'coop' ? 'Coop' : 'Solo';
    P.className = 'panel wide pausep';
    P.innerHTML = `
      <div class="pz">
        <div class="pz-left">
          <div class="pz-title"><span class="pz-ic">${icon('pause')}</span><div><h2>${online ? 'MENU' : 'PAUSE'}</h2><div class="pz-sub">${icon(view.map.icon)} ${view.map.name} · ${modeName}</div></div></div>
          <div class="pz-stats">
            <div><span>${icon('clock')}</span><b>${fmtTime(view.t)}</b><small>Temps</small></div>
            <div><span>${icon('zombie')}</span><b>${fmtNum(p.kills)}</b><small>Zombies</small></div>
            <div><span>${icon('star')}</span><b>${p.lvl}</b><small>Niveau</small></div>
            <div><span class="coin-c">${icon('coin')}</span><b>${p.runCoins}</b><small>Pièces</small></div>
          </div>
          <div class="pz-hp"><span>${icon('heart')} ${Math.ceil(p.hp)} / ${p.maxHp} PV</span><div class="pbar big"><i style="width:${Math.round(Math.max(0, p.hp / p.maxHp) * 100)}%"></i></div></div>
          <div class="pz-goals">
            ${!online && view.nextBoss ? `<div>${icon('boss')} Prochain Mastodonte<b>${fmtTime(Math.max(0, view.nextBoss - view.t))}</b></div>` : ''}
            ${!online ? `<div>${icon('trophy')} Record ${esc(view.map.name)}<b>${fmtTime(this.save.mapBest[view.map.id] || 0)}</b></div>` : ''}
            ${!online && view.t < 420 ? `<div>${icon('moon')} Nuit sanglante<b>${fmtTime(420 - view.t)}</b></div>` : ''}
          </div>
          ${online ? `<p class="pz-note">${icon('info')} La partie continue.</p>` : ''}
          <div class="pz-btns">
            <button class="btn primary big" id="bResume">${icon('play')} REPRENDRE</button>
            <button class="btn" id="bPSet">${icon('settings')} Paramètres</button>
            <button class="btn danger" id="bQuit">${icon('log-out')} ${online ? 'Quitter la partie' : 'Abandonner'}</button>
          </div>
          <div class="pz-keys kbd-only"><span><kbd>${esc(keyLabel(K.dash[0]))}</kbd> Roulade</span><span><kbd>${esc(keyLabel(K.nova[0]))}</kbd> Méga-Bombe</span><span><kbd>${esc(keyLabel(K.over[0]))}</kbd> Rage</span><span><kbd>${esc(keyLabel(K.hole[0]))}</kbd> Tornade</span></div>
        </div>
        <div class="pz-right">
          <div class="stitle">${icon('swords')} Armes · ${weapons.length}/${MAX_WEAPONS}</div>
          <div class="wslots">${slots.join('')}</div>
          <div class="stitle">${icon('sparkles')} Bonus</div>
          <div class="pchips">${passives.length ? passives.map(u => `<span class="pchip">${icon(u.icon)}<b>${u.name}</b>${pips(p.up[u.id], u.max)}</span>`).join('') : '<span class="muted">—</span>'}</div>
          ${online ? '' : `<div class="stitle">${icon('scroll-text')} Missions</div><div class="list">${this.missionsHTML(true)}</div>`}
        </div>
      </div>`;
    $('bResume').onclick = () => a.setState('play', null);
    $('bPSet').onclick = () => this.open('pSettings');
    $('bQuit').onclick = () => {
      if (online) { a.net.leaveRoom(); a.endSession(); this.refreshHome(); a.setState('menu', 'home'); }
      else { a.session.world.over = true; a.finishLocal(); }
    };
    a.setState(online ? 'play' : 'pause', 'pPause');
    if (online) a.state = 'play';
    if (!a.input.touch && a.input.pads.length) $('bResume').focus();
  }
  openRevive() {
    const a = this.app, s = this.save, P = this.panel('pRevive');
    P.innerHTML = `<div class="ptitle"><h2>TU T'ES FAIT MORDRE !</h2></div>
      
      <div class="btns"><button class="btn primary big" id="rvC" ${s.coins >= REVIVE_COST ? '' : 'disabled'}>${icon('heart')} Revivre · ${REVIVE_COST} ${icon('coin')}</button>
      <button class="btn accent big" id="rvG" ${s.gems >= REVIVE_GEMS ? '' : 'disabled'}>${icon('heart')} Revivre · ${REVIVE_GEMS} ${icon('gem')}</button></div>
      <div class="btns"><button class="btn" id="rvNo">Abandonner</button></div>`;
    const go = gems => {
      if (gems) { if (s.gems < REVIVE_GEMS) return; s.gems -= REVIVE_GEMS; } else { if (s.coins < REVIVE_COST) return; s.coins -= REVIVE_COST; }
      persist(s);
      for (const q of a.session.world.players) { q.opts = null; }
      for (const e of (a.session.revive(), a.session.drainEvents())) a.onEvent(e);
      a.setState('play', null);
    };
    $('rvC').onclick = () => go(false); $('rvG').onclick = () => go(true);
    $('rvNo').onclick = () => a.finishLocal();
    a.setState('revive', 'pRevive');
  }
  openOver(d) {
    const a = this.app, P = this.panel('pOver'), s = this.save;
    let html;
    if (d.local) {
      const w = d.world, p = d.player;
      const buyable = PERMS.filter(pp => !permCapped(pp, s.perm[pp.id] || 0) && permCost(pp, s.perm[pp.id] || 0) <= s.coins).length;
      const tip = buyable ? `${icon('store')} ${buyable} amélioration${buyable > 1 ? 's' : ''} disponible${buyable > 1 ? 's' : ''} dans la boutique` : `${icon('trophy')} Record : ${fmtTime(s.best)}. Encore une partie ?`;
      const pct1 = s.axp / axpFor(s.alvl);
      html = `<div class="ptitle"><h2>${w.base ? 'LE DRAPEAU EST TOMBÉ' : d.rec ? 'NOUVEAU RECORD !' : 'DÉVORÉ !'}</h2></div>${w.base ? `<p class="center" style="margin:-4px 0 8px;font-weight:800">${icon('flag')} Vagues repoussées : ${Math.max(0, w.base.wave - 1)} · meilleur : ${Math.max(0, (s.bestWave || 1) - 1)}</p>` : ''}
        <div class="stats">${this.stat('clock', fmtTime(w.t), 'Temps survécu')}${this.stat('zombie', fmtNum(p.kills), 'Zombies éliminés')}${this.stat('star', p.lvl, 'Niveau atteint')}${this.stat('boss', p.bossKills, 'Mastodontes')}${this.stat('flame', p.bestCombo, 'Combo max')}${this.stat('swords', fmtNum(p.dmgDone), 'Dégâts infligés')}</div>
        <div class="earn"><span style="color:#c98a00">+${d.earned} ${icon('coin')}</span>${p.gemsRun ? `<span style="color:#8a4fff">+${p.gemsRun} ${icon('gem')}</span>` : ''}${d.pts ? `<span class="pgain">+${d.pts} ${icon('ticket')}</span>` : ''}${w.map.mult > 1 ? `<small>${w.map.name} ×${String(w.map.mult).replace('.', ',')}</small>` : ''}<small>total : ${s.coins} pièces · ${s.gems} gemme${s.gems > 1 ? 's' : ''}</small></div>
        <div class="acc"><div class="shield sm">${s.alvl}</div><div class="xpbar big"><i id="oXp" style="width:${Math.round((d.ups.length ? 0 : d.axpBefore) * 100)}%"></i><span>+${d.axp} XP de compte</span></div></div>
        ${d.ups.length ? `<div class="lvup">${icon('shield')} NIVEAU DE COMPTE ${s.alvl} ! +${d.ups.reduce((x, u) => x + u.gems, 0)} ${icon('gem')} +${d.ups.reduce((x, u) => x + u.coins, 0)} ${icon('coin')}</div>` : ''}
        <p class="tip">${tip}</p>
        <div class="btns"><button class="btn primary big" id="oAgain">${icon('refresh-cw')} Rejouer</button><button class="btn" id="oShop">${icon('store')} Boutique</button><button class="btn" id="oMenu">${icon('house')} Menu</button></div>
        <div class="stitle">${icon('scroll-text')} Missions</div><div class="list">${this.missionsHTML(true)}</div>`;
      setTimeout(() => { const e = $('oXp'); if (e) e.style.width = Math.round(pct1 * 100) + '%'; }, 120);
      if (d.ups.length) setTimeout(() => a.audio.play('levelup'), 500);
    } else {
      const R = d.results;
      const mine = R.players.find(x => x.id === a.me);
      const title = R.mode === 'versus' ? (mine && mine.place === 1 ? 'VICTOIRE !' : mine ? ord(mine.place) + ' PLACE' : 'FIN DE PARTIE') : 'FIN DE PARTIE';
      html = `<div class="ptitle"><h2>${title}</h2></div>
        <div class="list">${R.players.slice().sort((x, y) => (x.place || 99) - (y.place || 99)).map(x => `<div class="row" ${x.id === a.me ? 'style="box-shadow:0 0 0 3px var(--yellow)"' : ''}><span class="ri" style="background:${x.color}">${R.mode === 'versus' ? `<b style="font-family:var(--fh);color:#fff">${x.place || '—'}</b>` : icon('user')}</span><div class="rb"><div class="rt">${flag(x.flag)} ${esc(x.name)}</div><div class="rd">${x.kills} zombies · niveau ${x.lvl} · ${fmtNum(x.dmg)} dégâts</div></div>${x.delta !== undefined ? `<div class="rw" style="color:${x.delta >= 0 ? '#2f7d1c' : '#b3202d'}">${x.delta >= 0 ? '+' : ''}${Math.round(x.delta)}<small style="font-size:11px;color:var(--mut)">${Math.round(x.mmr)} pts</small></div>` : ''}</div>`).join('')}</div>
        <div class="earn"><span style="color:#c98a00">+${d.coins || 0} ${icon('coin')}</span>${d.pts ? `<span class="pgain">+${d.pts} ${icon('ticket')}</span>` : ''}<small>Temps : ${fmtTime(R.time)}</small></div>
        <div class="btns"><button class="btn primary big" id="oAgain">${icon('refresh-cw')} ${R.ranked ? 'Nouvelle partie classée' : 'Rejouer'}</button><button class="btn" id="oMenu">${icon('house')} Menu</button></div>`;
    }
    P.innerHTML = html;
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('oAgain', () => { if (d.local) { const base = !!d.world.base; a.endSession(); if (base) a.startBase(); else a.startLocal(); } else { a.endSession(); this.open('pMulti'); if (d.results.ranked) a.net.queueJoin('versus'); else if (d.results.mode === 'coop' && d.results.quick) a.net.queueJoin('coop'); } });
    on('oShop', () => { this._shopFromOver = true; this.renderShop(); a.setState('over', 'pShop'); });
    on('oMenu', () => { a.endSession(); this.refreshHome(); a.setState('menu', 'home'); });
    this.overLock = performance.now() + 700;
    a.setState('over', 'pOver');
  }

  /* ---------- Clavier et manette dans les menus ---------- */
  onKey(e) {
    const a = this.app, st = a.state;
    if (e.code === 'KeyM' && !e.repeat) { a.save.settings.muted = !a.save.settings.muted; persist(a.save); a.audio.apply(); this.toast(a.save.settings.muted ? 'Son coupé' : 'Son activé', a.save.settings.muted ? 'volume-x' : 'volume-2', 'info'); return true; }
    if (e.code === 'Escape') {
      if (st === 'play' && a.overlay === 'pPause') { a.setState('play', null); return true; }
      if (st === 'menu' && a.overlay && a.overlay !== 'home') { if (a.overlay === 'pLobby') { a.net.leaveRoom(); this.open('pMulti'); } else this.back(); return true; }
      if (st === 'pause' && a.overlay !== 'pPause') { this.openPause(false); return true; }
      if (st === 'over' && a.overlay === 'pShop') { a.setState('over', 'pOver'); return true; }
    }
    if (st === 'levelup' && !e.repeat) {
      const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
      if (n !== undefined) { this.choose(n); return true; }
      if (e.code === 'KeyR') { $('bReroll') && $('bReroll').click(); return true; }
    }
    if (st === 'play' && a.session && a.session.net && !e.repeat) {
      const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
      if (n !== undefined && this.stripOpen) { a.net.choose(n); return true; }
    }
    if (st === 'menu' && a.overlay === 'home' && !e.repeat) {
      if (e.code === 'Enter') { e.preventDefault(); this.play(); return true; }
    }
    if (st === 'over' && a.overlay === 'pOver' && e.code === 'Enter' && performance.now() > this.overLock) { $('oAgain') && $('oAgain').click(); return true; }
    return false;
  }
  onPad(i, b) {
    const a = this.app, st = a.state;
    // Navigation au focus dans les menus : croix/stick = déplacer, A = valider, B = retour
    const focusables = () => [...document.querySelectorAll('.overlay.on button:not(:disabled), .overlay.on input')].filter(el => el.offsetParent !== null);
    const move = d => { const f = focusables(); if (!f.length) return; const k = f.indexOf(document.activeElement); f[(k + d + f.length) % f.length].focus(); a.audio.play('hover'); };
    if (st === 'play' && a.session) {
      if (a.overlay === 'pPause') { if (b === 9 || b === 1) a.setState('play', null); else if ([12, 22, 14, 20].includes(b)) move(-1); else if ([13, 23, 15, 21].includes(b)) move(1); else if (b === 0 && document.activeElement && document.activeElement.click) document.activeElement.click(); return; }
      const pid = 0;
      if (i > 0) return;
      const act = { 0: 'dash', 5: 'dash', 7: 'dash', 1: 'nova', 2: 'over', 3: 'hole', 9: 'pause' }[b];
      if (act) a.onAction(act, pid);
      if (a.session.net && this.stripOpen && [12, 14, 15].includes(b)) a.net.choose(b === 14 ? 0 : b === 12 ? 1 : 2);
      return;
    }
    if (st === 'levelup') {
      const n = a.session.view.playerById(this.lvPlayer).opts.length;
      if ([14, 4, 20].includes(b)) { this.padSel = (this.padSel + n - 1) % n; this.markPad(); a.audio.play('hover'); }
      if ([15, 5, 21].includes(b)) { this.padSel = (this.padSel + 1) % n; this.markPad(); a.audio.play('hover'); }
      if (b === 0) this.choose(this.padSel);
      if (b === 3) $('bReroll') && $('bReroll').click();
      return;
    }
    if (st === 'menu' && a.overlay === 'home') {
      if (b === 0 || b === 9) this.play();
      else if (b === 2) this.open('pMode');
      else if (b === 3) this.open('pSettings');
      return;
    }
    if ([12, 22, 14, 20].includes(b)) move(-1);
    else if ([13, 23, 15, 21].includes(b)) move(1);
    else if (b === 0) { const el = document.activeElement; if (el && el.click && el !== document.body) el.click(); else move(1); }
    else if (b === 1) { const c = document.querySelector('.overlay.on [data-close]'); if (c) c.click(); else if (st === 'pause') a.setState('play', null); }
    else if (b === 9 && st === 'pause') a.setState('play', null);
  }
}
