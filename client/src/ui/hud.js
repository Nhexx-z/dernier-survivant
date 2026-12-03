// Interface de jeu dessinée sur un canvas 2D par-dessus la 3D.
import { iconImg } from './icons.js';
import { UPGS, UPG, WEAPON_IDS, MAX_WEAPONS, ABIL, ABIL_CD, EVOS } from '../../../shared/data.js';
import { fmtTime, fmtNum } from '../game/progress.js';

const OL = '#1f2233', CREAM = '#fff6e3', TAU = Math.PI * 2;
const FONT = '"Lilita One", "Arial Black", system-ui, sans-serif';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Hud {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.W = 1; this.H = 1; this.DPR = 1; this.S = 1; this.safe = { t: 0, r: 0, b: 0, l: 0 };
    this.PJ = { x: 0, y: 0, ok: true };
    this.touchLayout = null;       // commandes tactiles en pixels CSS (lues par Input)
    this.fps = { t: 0, n: 0, v: 0 };
    this.dark = false;
  }
  // Couleurs des pastilles et cases selon le thème clair / sombre
  get paper() { return this.dark ? '#2a2f46' : CREAM; }
  get ink() { return this.dark ? '#eef0f8' : OL; }
  resize(W, H, safe, uiScale, touch) {
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    this.W = W; this.H = H; this.safe = safe;
    this.cv.width = Math.floor(W * this.DPR); this.cv.height = Math.floor(H * this.DPR);
    const base = touch ? clamp(Math.min(W / 760, H / 420), 0.78, 1.05) : clamp(Math.min(W / 1440, H / 810), 0.82, 1.6);
    this.S = base * (uiScale || 1);
  }
  begin() { const c = this.ctx; c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0); c.clearRect(0, 0, this.W, this.H); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
  scaled() { this.ctx.setTransform(this.DPR * this.S, 0, 0, this.DPR * this.S, 0, 0); }
  rr(x, y, w, h, r) { const c = this.ctx; c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  text(t, x, y, size, fill, align = 'left', lw = 0, stroke = OL) {
    const c = this.ctx;
    c.font = size + 'px ' + FONT; c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round';
    if (lw) { c.lineWidth = lw; c.strokeStyle = stroke; c.strokeText(t, x, y); }
    c.fillStyle = fill; c.fillText(t, x, y);
  }
  icon(name, x, y, s, color = OL, stroke = 2.2) { const im = iconImg(name, color, stroke); if (im) this.ctx.drawImage(im, x, y, s, s); }
  bar(x, y, w, h, frac, c1, c2) {
    const c = this.ctx;
    c.fillStyle = OL; this.rr(x, y, w, h, h / 2); c.fill();
    c.fillStyle = '#454a66'; this.rr(x + 2.5, y + 2.5, w - 5, h - 5, (h - 5) / 2); c.fill();
    if (frac > 0) {
      const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, c1); g.addColorStop(1, c2);
      c.fillStyle = g; this.rr(x + 2.5, y + 2.5, Math.max(h - 5, (w - 5) * frac), h - 5, (h - 5) / 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.3)'; this.rr(x + 5, y + 3.5, Math.max(0, (w - 10) * frac), (h - 5) * 0.32, 2); c.fill();
    }
  }
  // Pastille crème avec icône
  chip(x, y, h, ic, txt, align, col) {
    const c = this.ctx;
    c.font = Math.round(h * 0.5) + 'px ' + FONT;
    const tw = c.measureText(txt).width, w = tw + h * 1.35 + 6;
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    c.fillStyle = 'rgba(31,34,51,0.85)'; this.rr(x0, y + 2.5, w, h, h / 2); c.fill();
    c.fillStyle = this.paper; c.strokeStyle = OL; c.lineWidth = 2.5; this.rr(x0, y, w, h, h / 2); c.fill(); c.stroke();
    if (ic) this.icon(ic, x0 + h * 0.28, y + h * 0.2, h * 0.6, col || this.ink);
    this.text(txt, x0 + (ic ? h * 1.02 : h * 0.4) + 2, y + h / 2 + 1, Math.round(h * 0.5), this.ink, 'left');
    return w;
  }
  shield(x, y, w, h, lvl, pulse) {
    const c = this.ctx;
    const path = () => {
      c.beginPath(); c.moveTo(x + 8, y); c.lineTo(x + w - 8, y); c.quadraticCurveTo(x + w, y, x + w, y + 8); c.lineTo(x + w, y + h * 0.52);
      c.quadraticCurveTo(x + w, y + h * 0.82, x + w / 2, y + h); c.quadraticCurveTo(x, y + h * 0.82, x, y + h * 0.52); c.lineTo(x, y + 8); c.quadraticCurveTo(x, y, x + 8, y); c.closePath();
    };
    c.save(); c.translate(x + w / 2, y + h / 2); c.scale(pulse, pulse); c.translate(-x - w / 2, -y - h / 2);
    c.fillStyle = OL; c.save(); c.translate(0, 3.5); path(); c.fill(); c.restore();
    const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#ffe680'); g.addColorStop(1, '#ffb300');
    c.fillStyle = g; c.strokeStyle = OL; c.lineWidth = 3; path(); c.fill(); c.stroke();
    this.text('NIV', x + w / 2, y + h * 0.26, 9, '#fff', 'center', 2.6);
    this.text(String(lvl), x + w / 2, y + h * 0.56, lvl >= 100 ? 15 : 20, '#fff', 'center', 3.6);
    c.restore();
  }
  slot(x, y, s, u, lvl, evo, ts) {
    const c = this.ctx;
    c.fillStyle = 'rgba(31,34,51,0.85)'; this.rr(x, y + 2.5, s, s, 9); c.fill();
    if (!u) { c.fillStyle = 'rgba(255,246,227,0.28)'; c.strokeStyle = 'rgba(31,34,51,0.6)'; c.lineWidth = 2; this.rr(x, y, s, s, 9); c.fill(); c.stroke(); return; }
    if (evo) { const g = c.createLinearGradient(0, y, 0, y + s); g.addColorStop(0, '#fff1a8'); g.addColorStop(1, '#ffb300'); c.fillStyle = g; } else c.fillStyle = this.paper;
    c.strokeStyle = OL; c.lineWidth = 2.5; this.rr(x, y, s, s, 9); c.fill(); c.stroke();
    this.icon(u.icon, x + s * 0.18, y + s * 0.16, s * 0.64, evo ? OL : this.ink, 2.1);
    const lab = evo ? 'ÉVO' : lvl >= u.max ? 'MAX' : String(lvl);
    c.font = '10px ' + FONT;
    const bw = Math.max(15, c.measureText(lab).width + 8);
    c.fillStyle = evo ? '#ff4f5e' : lvl >= u.max ? '#ffcb3d' : '#ffffff'; c.strokeStyle = OL; c.lineWidth = 2;
    this.rr(x + s - bw + 4, y + s - 11, bw, 15, 6); c.fill(); c.stroke();
    this.text(lab, x + s - bw / 2 + 4, y + s - 3, 10, evo ? '#fff' : OL, 'center');
    if (evo) { c.globalAlpha = 0.35 + 0.25 * Math.sin(ts * 5); c.strokeStyle = '#fff'; c.lineWidth = 2; this.rr(x + 3, y + 3, s - 6, s - 6, 7); c.stroke(); c.globalAlpha = 1; }
  }

  /* ---------- Éléments du monde (chiffres de dégâts, éclairs, étiquettes des joueurs) ---------- */
  world(view, fx, core, me) {
    const c = this.ctx, PJ = this.PJ;
    c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    c.globalCompositeOperation = 'lighter'; c.lineJoin = 'round'; c.lineCap = 'round';
    for (const b of fx.bolts) {
      const k = clamp(b.life / 0.2, 0, 1), n = b.pts.length;
      c.beginPath();
      for (let i = 0; i < n; i += 2) { core.project(b.pts[i], i === 0 ? 32 : i >= n - 2 ? 22 : 22 + Math.random() * 16, b.pts[i + 1], PJ); c.lineTo(PJ.x, PJ.y); }
      c.strokeStyle = 'rgba(80,190,255,' + 0.6 * k + ')'; c.lineWidth = 9; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,' + k + ')'; c.lineWidth = 2.6; c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
    const fk = this.W < 600 ? 0.85 : 1;
    for (const t of fx.texts) {
      core.project(t.x, t.h, t.y, PJ);
      if (!PJ.ok) continue;
      const age = t.max - t.life, pop = age < 0.1 ? 1 + (0.1 - age) * 5 : 1;
      c.globalAlpha = clamp(t.life / 0.3, 0, 1);
      this.text(t.txt, PJ.x, PJ.y, Math.round((t.crit ? 22 : 14) * fk * pop), t.col, 'center', t.crit ? 5 : 3.5);
    }
    for (const t of fx.pops) {
      core.project(t.x, t.h, t.y, PJ);
      if (!PJ.ok) continue;
      const age = t.max - t.life, pop = age < 0.15 ? 0.5 + age / 0.15 * 0.6 : 1.1 - Math.min(0.1, age - 0.15);
      c.globalAlpha = clamp(t.life / 0.4, 0, 1);
      c.save(); c.translate(PJ.x, PJ.y); c.rotate(-0.05); c.scale(pop, pop);
      this.text(t.txt, 0, 0, Math.round(t.size * fk), t.col, 'center', 6);
      c.restore();
    }
    c.globalAlpha = 1;
    const multi = view.players.length > 1;
    for (const p of view.players) {
      if (p.out) continue;
      if (p.down) { core.project(p.x, 30, p.y, PJ); this.text(p.downT > 0 ? Math.ceil(p.downT) + ' s' : 'K.O.', PJ.x, PJ.y - 24, 18, '#ff8a8a', 'center', 4); continue; }
      const hr = clamp(p.hp / p.maxHp, 0, 1);
      core.project(p.x, 64, p.y, PJ);
      c.fillStyle = OL; this.rr(PJ.x - 22, PJ.y - 4, 44, 8, 4); c.fill();
      if (hr > 0) { c.fillStyle = hr < 0.3 ? '#ff5a5f' : '#7ed957'; this.rr(PJ.x - 20, PJ.y - 2, 40 * hr, 4, 2); c.fill(); }
      if (multi) {
        const name = p.id === me ? 'Toi' : p.name;
        c.font = '13px ' + FONT;
        const w = c.measureText(name).width + 14;
        c.fillStyle = p.color || '#4aa8ff'; c.strokeStyle = OL; c.lineWidth = 2.2;
        this.rr(PJ.x - w / 2, PJ.y - 26, w, 18, 7); c.fill(); c.stroke();
        this.text(name, PJ.x, PJ.y - 16.5, 13, '#fff', 'center', 2.4);
      }
    }
  }

  /* ---------- HUD principal ---------- */
  draw(st) {
    const { view, me, ts, fx, core, coop, touch, mode, pending } = st;
    const c = this.ctx, p = view.playerById(me);
    if (!p) return;
    this.scaled();
    const S = this.S, W = this.W / S, H = this.H / S, mob = W < 620;
    const L = this.safe.l / S + 12, T = this.safe.t / S + 12, R = W - this.safe.r / S - 12, B = H - this.safe.b / S - 12;
    // Bouclier + barres
    const sw = 52, sh = 58;
    this.shield(L, T, sw, sh, p.lvl, 1 + (st.lvlFx || 0) * 0.25);
    const hx = L + sw + 8, hw = mob ? clamp(R - 150 - hx, 100, 210) : clamp(W * 0.2, 180, 280);
    let by = T + 3;
    const plBar = (q, h, label) => {
      const r = clamp(q.hp / q.maxHp, 0, 1), low = r < 0.3;
      this.bar(hx, by, hw, h, q.down ? 0 : r, low ? '#ff8a8a' : '#ff7b7b', low ? '#d7263d' : '#e63946');
      const txt = q.down ? (q.out ? 'ÉLIMINÉ' : 'À TERRE') : Math.ceil(q.hp) + ' / ' + q.maxHp;
      this.text(txt, hx + hw / 2 + (label ? 8 : 0), by + h / 2 + 0.5, h > 18 ? 13 : 11, '#fff', 'center', 3);
      if (label) {
        c.fillStyle = q.color || '#4aa8ff'; c.strokeStyle = OL; c.lineWidth = 2.2;
        this.rr(hx - 4, by - 2, 26, h + 4, 7); c.fill(); c.stroke();
        this.text(label, hx + 9, by + h / 2 + 1, 11, '#fff', 'center');
      }
      by += h + 4;
    };
    if (coop) for (const q of view.players) plBar(q, 18, 'J' + (q.id + 1));
    else plBar(p, 22, '');
    this.bar(hx, by, hw, 13, clamp(p.xp / p.xpNext, 0, 1), '#9ef36a', '#3fae2a');
    by += 17;
    // Armes (5 cases) puis bonus passifs
    const ss = mob ? 32 : 38, gap = 5;
    let sx = L;
    const sy = Math.max(by + 4, T + sh + 10);
    const owned = WEAPON_IDS.filter(w => p.up[w]);
    for (let i = 0; i < MAX_WEAPONS; i++) {
      const id = owned[i], u = id ? UPG[id] : null;
      this.slot(sx, sy, ss, u, u ? p.up[id] : 0, u ? p.evo[id] : false, ts);
      sx += ss + gap;
    }
    let px = L, py = sy + ss + 9;
    for (const u of UPGS) {
      if (u.weapon || !p.up[u.id]) continue;
      const l = p.up[u.id];
      c.fillStyle = 'rgba(31,34,51,0.7)'; this.rr(px, py, 22, 22, 6); c.fill();
      this.icon(u.icon, px + 3, py + 3, 16, '#fff6e3', 2.2);
      this.text(l >= u.max ? 'MAX' : String(l), px + 25, py + 12, 11, l >= u.max ? '#ffcb3d' : '#fff', 'left', 3);
      px += 50;
      if (px > L + MAX_WEAPONS * (ss + gap)) { px = L; py += 26; }
    }
    // Chrono, compteurs
    const pauseW = 56;
    let rightY;
    const BS = view.base;
    if (mob) {
      if (!BS) this.chip(R - pauseW, T + 2, 32, 'clock', fmtTime(view.t), 'right');
      const w1 = this.chip(R, T + 44, 28, 'coin', String(p.runCoins), 'right', '#c98a00');
      this.chip(R - w1 - 6, T + 44, 28, 'zombie', fmtNum(p.kills), 'right');
      rightY = T + 92;
    } else {
      if (!BS) this.chip(W / 2, T, 42, 'clock', fmtTime(view.t), 'center');
      const w1 = this.chip(R - pauseW, T + 4, 34, 'coin', String(p.runCoins), 'right', '#c98a00');
      this.chip(R - pauseW - w1 - 8, T + 4, 34, 'zombie', fmtNum(p.kills), 'right');
      rightY = T + 66;
    }
    if (BS) rightY = this.baseHud(st, BS, p, W, H, T, R, mob, rightY);
    // Mode compétitif : survivants restants, rang, malédiction
    if (mode === 'versus') {
      const left = view.players.filter(q => !q.out).length;
      const y = mob ? T + 82 : T + 50;
      this.chip(mob ? R : W / 2, y, 30, 'users', left + ' en vie', mob ? 'right' : 'center', '#ff4f5e');
      const cw = 140, cx0 = (mob ? R - cw : W / 2 - cw / 2), cy0 = y + 38;
      this.text('MALÉDICTION', cx0 + cw / 2, cy0 - 7, 11, '#d7c2ff', 'center', 3);
      this.bar(cx0, cy0, cw, 11, clamp(p.curse / 70, 0, 1), '#d7a8ff', '#8e44ff');
      rightY = Math.max(rightY, cy0 + 30);
    }
    // Combo
    if (p.combo >= 5) {
      const s = 1 + (st.comboPop || 0) * 0.4;
      c.save(); c.translate(R - 4, rightY); c.rotate(-0.04 + Math.sin(ts * 9) * 0.025); c.scale(s, s);
      this.text('COMBO ×' + p.combo, 0, 0, mob ? 19 : 22, p.combo < 25 ? '#9be9ff' : p.combo < 75 ? '#ffcb3d' : '#ff7b9c', 'right', 5);
      c.restore();
      if (p.comboT > 0) this.bar(R - (mob ? 110 : 140), rightY + 15, mob ? 106 : 136, 9, p.comboT / 2.5, '#9be9ff', '#4aa8ff');
    }
    // Barre du boss
    let boss = null;
    for (const e of view.enemies) if (e.boss && !e.dead) { boss = e; break; }
    if (boss) {
      const bw = Math.min(440, W - 40), bx = (W - bw) / 2, byy = mob ? Math.max(py + 40, T + 128) : T + (mode === 'versus' ? 128 : 84);
      this.icon('boss', W / 2 - 78, byy - 22, 18, '#ff8a8a', 2.4);
      this.text('MASTODONTE', W / 2 + 8, byy - 12, 16, '#ff8a8a', 'center', 4);
      this.bar(bx, byy, bw, 16, clamp(boss.hpFrac ?? boss.hp / boss.maxHp, 0, 1), '#ff8a8a', '#c1121f');
    }
    // Flèches : caisses, coéquipiers et rivaux hors écran
    c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    const arrows = [];
    for (const dr of view.drops) if (dr.type === 'chest') arrows.push([dr.x, dr.y, '#ffd23f', null]);
    for (const q of view.players) if (q.id !== me && !q.out) arrows.push([q.x, q.y, q.color || '#4aa8ff', q.name]);
    const RW = this.W, RH = this.H, PJ = this.PJ;
    for (const [x, y, col, name] of arrows) {
      core.project(x, 12, y, PJ);
      const qx = PJ.ok ? PJ.x : RW - PJ.x, qy = PJ.ok ? PJ.y : RH - PJ.y;
      if (PJ.ok && qx > 0 && qx < RW && qy > 0 && qy < RH) continue;
      const a = Math.atan2(qy - RH / 2, qx - RW / 2);
      const ax = clamp(RW / 2 + Math.cos(a) * RW, 40, RW - 40), ay = clamp(RH / 2 + Math.sin(a) * RH, 140 * S, RH - 140 * S);
      c.save(); c.translate(ax, ay); c.rotate(a);
      c.fillStyle = col; c.strokeStyle = OL; c.lineWidth = 3;
      c.beginPath(); c.moveTo(18, 0); c.lineTo(-9, -12); c.lineTo(-4, 0); c.lineTo(-9, 12); c.closePath(); c.fill(); c.stroke();
      c.restore();
      if (name) this.text(name, ax - Math.cos(a) * 26, ay - Math.sin(a) * 26, 12, '#fff', 'center', 3);
    }
    this.scaled();
    // Bannière (grands événements uniquement)
    if (st.banner) {
      const b = st.banner, age = b.max - b.life;
      const s = age < 0.25 ? 0.5 + age / 0.25 * 0.6 : age < 0.4 ? 1.1 - (age - 0.25) / 0.15 * 0.1 : 1;
      c.globalAlpha = clamp(b.life * 2, 0, 1);
      c.save(); c.translate(W / 2, H * 0.28); c.scale(s, s);
      if (b.icon) this.icon(b.icon, -18, -64, 36, b.col || '#ffcb3d', 2.6);
      this.text(b.text, 0, 0, Math.min(36, W / 14), b.col || '#ffcb3d', 'center', 7);
      if (b.sub) this.text(b.sub, 0, 34, 16, '#fff', 'center', 4);
      c.restore();
      c.globalAlpha = 1;
    }
    if (touch) { this.layoutTouch(W, H); this.touchControls(st, p); } else this.touchLayout = null;
    this.abilities(p, view, ts, touch, coop, W, H, B, st.press);
    // Radar
    if (!touch) this.radar(view, me, L, B, mode, core);
    // Améliorations en attente (mode en ligne : non bloquant)
    if (pending) this.text('AMÉLIORATION PRÊTE' + (touch ? '' : ' — touches 1, 2, 3'), W / 2, H - 150, 15, '#ffcb3d', 'center', 4);
    // Aide de début de partie
    if (st.hint) {
      c.globalAlpha = clamp(st.hint.life, 0, 1);
      this.text(st.hint.text, W / 2, H * 0.66, mob ? 16 : 19, '#fff', 'center', 4);
      if (st.hint.sub) this.text(st.hint.sub, W / 2, H * 0.66 + 28, mob ? 14 : 16, '#ffe9a8', 'center', 4);
      c.globalAlpha = 1;
    }
    c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    if (st.fpsOn) this.text(Math.round(st.fpsVal) + ' FPS', this.W - 12, this.H - 12, 13, '#fff', 'right', 3);
  }
  // Défense de base : vague, compte à rebours, drapeau, bois, direction des hordes, progression de la coupe
  baseHud(st, BS, p, W, H, T, R, mob, rightY) {
    const c = this.ctx, cx = W / 2;
    const alive = st.view.enemies.reduce((a, e) => a + (e.dead ? 0 : 1), 0) + BS.queue.length;
    const txt = BS.phase === 'prep' ? (BS.wave ? 'VAGUE ' + (BS.wave + 1) : 'PREMIÈRE VAGUE') + ' DANS ' + fmtTime(Math.ceil(BS.timer)) : 'VAGUE ' + BS.wave + ' · ' + alive + ' zombies';
    this.chip(cx, T, mob ? 32 : 40, BS.phase === 'prep' ? 'hammer' : 'zombie', txt, 'center', BS.phase === 'prep' ? '#2f7a2f' : '#c0392b');
    // drapeau
    const fw = mob ? 170 : 260, fy = T + (mob ? 40 : 50), r = Math.max(0, BS.flag.hp / BS.flag.maxHp);
    this.bar(cx - fw / 2, fy, fw, mob ? 14 : 18, r, r < 0.3 ? '#ff8a8a' : '#ffd36b', r < 0.3 ? '#d7263d' : '#e09a1a');
    this.text('DRAPEAU ' + Math.ceil(BS.flag.hp), cx, fy + (mob ? 7 : 9) + 0.5, mob ? 10 : 12, '#fff', 'center', 3);
    // bois
    const wy = rightY + 2;
    this.chip(R, wy, mob ? 28 : 34, 'trees', Math.floor(BS.wood) + ' bois', 'right', '#7a4a16');
    // direction des hordes (flèches au bord de l'écran)
    if (BS.phase === 'wave' && st.core) {
      const core = st.core, o = { x: 0, y: 0, ok: false }, S = this.S;
      for (const a of BS.dirs) {
        core.project(BS.flag.x + Math.cos(a) * 1500, 0, BS.flag.y + Math.sin(a) * 1500, o);
        const sx = o.x / S, sy = o.y / S, dx = sx - W / 2, dy = sy - H / 2, k = Math.min((W / 2 - 40) / Math.abs(dx || 1), (H / 2 - 60) / Math.abs(dy || 1), 1);
        if (k >= 1) continue;
        const ax = W / 2 + dx * k, ay = H / 2 + dy * k, ang = Math.atan2(dy, dx);
        c.save(); c.translate(ax, ay); c.rotate(ang);
        c.globalAlpha = 0.65 + 0.35 * Math.sin(st.ts * 6);
        c.fillStyle = '#ff4f5e'; c.strokeStyle = '#1f2233'; c.lineWidth = 3;
        c.beginPath(); c.moveTo(18, 0); c.lineTo(-10, -13); c.lineTo(-4, 0); c.lineTo(-10, 13); c.closePath(); c.fill(); c.stroke();
        c.restore();
      }
      c.globalAlpha = 1;
    }
    // coupe / réparation : anneau de progression au-dessus du survivant
    if (p.chopping && st.core) {
      const o = { x: 0, y: 0, ok: false };
      st.core.project(p.x, 70, p.y, o);
      const x = o.x / this.S, y = o.y / this.S, k = p.chopping === 1 ? (p.chopT || 0) / 0.42 : 1;
      c.lineWidth = 5; c.strokeStyle = 'rgba(31,34,51,.8)'; c.beginPath(); c.arc(x, y, 14, 0, TAU); c.stroke();
      c.strokeStyle = p.chopping === 1 ? '#ffd36b' : '#7be37b'; c.beginPath(); c.arc(x, y, 14, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, k)); c.stroke();
    }
    return wy + 44;
  }
  abilities(p, view, ts, touch, coop, W, H, B, press) {
    const c = this.ctx, am = (1 - 0.08 * (p.perm?.ultcd || 0)) * (1 - 0.1 * (p.up.focus || 0));
    const pos = {}, now = performance.now();
    if (touch) {
      for (const id in this.tl.pos) { const b = this.tl.pos[id]; pos[id] = [b.x - b.r, b.y - b.r, b.r * 2]; }
    } else {
      const s = 60, g = 14, tw = ABIL.length * s + (ABIL.length - 1) * g, x0 = (W - tw) / 2, y0 = B - s - 18;
      ABIL.forEach((a, i) => { pos[a.id] = [x0 + i * (s + g), y0, s]; });
    }
    const keys = this.keyLabels || {};
    for (const a of ABIL) {
      const [x, y, s] = pos[a.id];
      let ready, rem = 0, full = 1;
      if (a.id === 'nova') ready = p.charge >= 100;
      else if (a.id === 'dash') { rem = p.dashCd; full = ABIL_CD.dash * am; ready = rem <= 0; }
      else if (a.id === 'over') { rem = p.abOver; full = ABIL_CD.over * am; ready = rem <= 0; }
      else { rem = p.abHole; full = ABIL_CD.hole * am; ready = rem <= 0; }
      const cx = x + s / 2, cy = y + s / 2, R = s / 2, pt = press && press[a.id] ? (now - press[a.id]) / 160 : 1;
      const pulse = (ready ? 1 + 0.04 * Math.sin(ts * 7) : 1) * (pt < 1 ? 0.86 + 0.14 * pt : 1);
      // super prête (Méga-Bombe) : halo doré qui pulse
      if (a.id === 'nova' && ready) {
        c.strokeStyle = `rgba(255,214,61,${0.45 + 0.35 * Math.sin(ts * 6)})`; c.lineWidth = 7;
        c.beginPath(); c.arc(cx, cy, R * pulse + 7, 0, TAU); c.stroke();
      }
      c.fillStyle = OL; c.beginPath(); c.arc(cx, cy + 3.5, R * pulse, 0, TAU); c.fill();
      c.fillStyle = ready ? a.col : '#c9ccd6'; c.beginPath(); c.arc(cx, cy, R * pulse, 0, TAU); c.fill();
      if (a.id === 'nova' && !ready) {
        c.save(); c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.clip();
        const fh = s * p.charge / 100; c.fillStyle = a.col; c.fillRect(x, y + s - fh, s, fh); c.restore();
      } else if (!ready) {
        c.fillStyle = 'rgba(31,34,51,0.45)';
        c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(rem / full, 0, 1)); c.closePath(); c.fill();
      }
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.beginPath(); c.ellipse(cx - R * 0.25, cy - R * 0.45, R * 0.42, R * 0.18, -0.4, 0, TAU); c.fill();
      c.strokeStyle = OL; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, R * pulse, 0, TAU); c.stroke();
      c.globalAlpha = ready ? 1 : 0.6;
      this.icon(a.icon, cx - s * 0.24, cy - s * 0.24, s * 0.48, '#ffffff', 2.4);
      c.globalAlpha = 1;
      if (!ready) this.text(a.id === 'nova' ? Math.floor(p.charge) + '%' : String(Math.ceil(rem)), cx, cy + 1, s < 64 ? 16 : 18, '#fff', 'center', 4.5);
      if (a.id === 'over' && p.overT > 0) this.bar(x + 4, y - 14, s - 8, 10, p.overT / 6, '#ffb199', '#ff5a5f');
      if (!touch && keys[a.id]) {
        c.font = '12px ' + FONT;
        const kw = c.measureText(keys[a.id]).width + 14;
        c.fillStyle = '#ffcb3d'; c.strokeStyle = OL; c.lineWidth = 2.2;
        this.rr(cx - kw / 2, y + s - 6, kw, 18, 7); c.fill(); c.stroke();
        this.text(keys[a.id], cx, y + s + 3.5, 12, OL, 'center');
      }
    }
  }
  /* ---------- Commandes tactiles (paysage) ---------- */
  // Joystick à gauche, stick de tir en bas à droite, capacités en arc autour du stick (unités HUD → pixels CSS pour Input)
  layoutTouch(W, H) {
    const S = this.S, sf = this.safe;
    const R = W - sf.r / S - 12, B = H - sf.b / S - 10, L = sf.l / S + 12;
    const ax = R - 74, ay = B - 62, ar = 54, arc = 122;
    // angles en degrés (écran, y vers le bas) : super à gauche, roulade en haut à gauche, puis tornade et rage au-dessus
    const BTN = { nova: [188, 41], dash: [228, 33], hole: [262, 28], over: [294, 28] };
    const pos = {};
    for (const id in BTN) { const [deg, r] = BTN[id], g = deg * Math.PI / 180; pos[id] = { x: ax + Math.cos(g) * arc, y: ay + Math.sin(g) * arc, r }; }
    const jx = L + 82, jy = B - 72, jr = 58;
    this.tl = { ax, ay, ar, jx, jy, jr, pos };
    this.touchLayout = {
      split: this.W * 0.5,
      atk: { x: ax * S, y: ay * S, r: ar * S },
      joy: { x: jx * S, y: jy * S, r: jr * S },
      buttons: Object.keys(pos).map(id => ({ id, x: pos[id].x * S, y: pos[id].y * S, r: pos[id].r * S })),
    };
  }
  stickKnob(x, y, r, c1, c2) {
    const c = this.ctx;
    c.fillStyle = OL; c.beginPath(); c.arc(x, y + 3.5, r, 0, TAU); c.fill();
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, c1); g.addColorStop(1, c2);
    c.fillStyle = g; c.strokeStyle = OL; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(x - r * 0.25, y - r * 0.45, r * 0.42, r * 0.18, -0.4, 0, TAU); c.fill();
  }
  touchControls(st, p) {
    const c = this.ctx, T = this.tl, S = this.S, inp = st.input;
    if (!inp) return;
    // repère de visée au sol (bande qui part du survivant)
    const a = inp.atk, aim = inp.touchAim();
    if (aim && !p.down) this.aimGuide(st, p, aim);
    // joystick de déplacement : fantôme au repos, sous le pouce quand on le touche
    const j = inp.joy;
    let jx = T.jx, jy = T.jy, kx = 0, ky = 0;
    if (j.on) {
      jx = j.ox / S; jy = j.oy / S;
      const dx = (j.x - j.ox) / S, dy = (j.y - j.oy) / S, l = Math.hypot(dx, dy), m = T.jr * 0.8, k = l > m ? m / l : 1;
      kx = dx * k; ky = dy * k;
    }
    c.globalAlpha = j.on ? 1 : 0.5;
    c.fillStyle = 'rgba(31,34,51,0.3)'; c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 3;
    c.beginPath(); c.arc(jx, jy, T.jr, 0, TAU); c.fill(); c.stroke();
    this.stickKnob(jx + kx, jy + ky, 25, '#bfe3ff', '#3f8ee8');
    c.globalAlpha = 1;
    // stick de tir
    let ox = 0, oy = 0;
    if (a.on) {
      const dx = (a.x - a.ox) / S, dy = (a.y - a.oy) / S, l = Math.hypot(dx, dy), m = T.ar * 0.85, k = l > m ? m / l : 1;
      ox = dx * k; oy = dy * k;
    }
    const firing = inp.touchFire();
    c.fillStyle = firing ? 'rgba(255,79,94,0.38)' : 'rgba(31,34,51,0.3)'; c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 3;
    c.beginPath(); c.arc(T.ax, T.ay, T.ar, 0, TAU); c.fill(); c.stroke();
    this.stickKnob(T.ax + ox, T.ay + oy, 30, '#ffb0a8', '#e63946');
    this.icon('crosshair', T.ax + ox - 14, T.ay + oy - 14, 28, '#ffffff', 2.6);
  }
  aimGuide(st, p, dir) {
    const c = this.ctx, core = st.core, PJ = this.PJ;
    const len = 300, nx = -dir[1], ny = dir[0];
    const at = (d, w) => [p.x + dir[0] * d + nx * w, p.y + dir[1] * d + ny * w];
    const pts = [at(30, 15), at(len, 24), at(len + 34, 0), at(len, -24), at(30, -15)];
    c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    c.beginPath();
    pts.forEach(([x, y], i) => { core.project(x, 3, y, PJ); if (i) c.lineTo(PJ.x, PJ.y); else c.moveTo(PJ.x, PJ.y); });
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.2)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 2.2; c.lineJoin = 'round'; c.stroke();
    this.scaled();
  }
  radar(view, me, L, B, mode, core) {
    const c = this.ctx, R = 58, cx = L + R, cy = B - R - 4, scale = R / 1300;
    const p = view.playerById(me) || view.players[0];
    if (!p) return;
    c.fillStyle = 'rgba(31,34,51,0.55)'; c.strokeStyle = OL; c.lineWidth = 2.5;
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill(); c.stroke();
    c.save(); c.beginPath(); c.arc(cx, cy, R - 1, 0, TAU); c.clip();
    if (view.arena) { c.strokeStyle = 'rgba(255,79,94,0.8)'; c.lineWidth = 2; c.beginPath(); c.arc(cx - p.x * scale, cy - p.y * scale, view.arena * scale, 0, TAU); c.stroke(); }
    c.fillStyle = 'rgba(160,230,110,0.55)';
    let n = 0;
    for (const e of view.enemies) {
      if (++n > 260) break;
      const x = cx + (e.x - p.x) * scale, y = cy + (e.y - p.y) * scale;
      if (e.boss) continue;
      c.fillRect(x - 1, y - 1, 2, 2);
    }
    for (const e of view.enemies) if (e.boss) { c.fillStyle = '#ff4f5e'; c.beginPath(); c.arc(cx + (e.x - p.x) * scale, cy + (e.y - p.y) * scale, 4, 0, TAU); c.fill(); }
    for (const d of view.drops) if (d.type === 'chest') { c.fillStyle = '#ffd23f'; c.fillRect(cx + (d.x - p.x) * scale - 3, cy + (d.y - p.y) * scale - 3, 6, 6); }
    for (const q of view.players) {
      if (q.out) continue;
      c.fillStyle = q.color || '#4aa8ff'; c.strokeStyle = '#fff'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(cx + (q.x - p.x) * scale, cy + (q.y - p.y) * scale, q.id === me ? 4.5 : 3.5, 0, TAU); c.fill(); c.stroke();
    }
    c.restore();
    // Champ de vision
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1;
    c.strokeRect(cx - core.viewHX * scale, cy - core.viewHZ * scale, core.viewHX * 2 * scale, core.viewHZ * 2 * scale);
  }
  overlay(st) {
    // Voile rouge (dégâts / vie faible) et voile doré (rage) quand le post-traitement est désactivé
    const c = this.ctx;
    c.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    if (st.red > 0) {
      const g = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
      g.addColorStop(0, 'rgba(230,20,40,0)'); g.addColorStop(1, 'rgba(230,20,40,' + clamp(st.red, 0, 1) * 0.75 + ')');
      c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
    }
    if (st.warm > 0) {
      const g = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.4, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
      g.addColorStop(0, 'rgba(255,70,30,0)'); g.addColorStop(1, 'rgba(255,70,30,' + st.warm * 0.45 + ')');
      c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
    }
    if (st.flash > 0) { c.fillStyle = 'rgba(255,253,235,' + clamp(st.flash, 0, 1) * 0.7 + ')'; c.fillRect(0, 0, this.W, this.H); }
  }
}
export { EVOS };
