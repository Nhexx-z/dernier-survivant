// Entrées : clavier (touches modifiables), souris (visée), manettes, tactile (joystick virtuel).
export const KEY_LABELS = {
  Space: 'Espace', ShiftLeft: 'Maj G', ShiftRight: 'Maj D', Enter: 'Entrée', NumpadEnter: 'Entrée', Escape: 'Échap', Backspace: 'Retour',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ControlLeft: 'Ctrl G', ControlRight: 'Ctrl D', AltLeft: 'Alt', Tab: 'Tab',
};
// Affiche le caractère réellement imprimé sur le clavier du joueur (AZERTY, QWERTZ…) quand c'est possible
const layoutMap = { map: null };
try { if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => { layoutMap.map = m; }).catch(() => {}); } catch (e) { /* non pris en charge */ }
export function keyLabel(code) {
  if (!code) return '—';
  if (KEY_LABELS[code]) return KEY_LABELS[code];
  if (layoutMap.map && layoutMap.map.get(code)) return layoutMap.map.get(code).toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Pavé ' + code.slice(6);
  return code;
}

export class Input {
  constructor(canvas, getKeys) {
    this.canvas = canvas;
    this.getKeys = getKeys;        // () => table d'association action → [codes]
    this.down = new Set();
    this.mouse = { x: 0, y: 0, in: false, buttons: 0, moved: 0 };
    // Tactile (paysage, comme les jeux de combat mobiles) : moitié gauche = joystick flottant ;
    // stick de tir fixe en bas à droite (glisser = viser, toucher = tir auto) ; capacités autour du stick.
    this.joy = { on: false, id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.atk = { on: false, id: null, ox: 0, oy: 0, x: 0, y: 0, t0: 0, drag: false, tap: 0 };
    this.placeId = null;           // doigt qui pose une construction (défense de base)
    this.layout = null;            // positions des commandes tactiles en pixels CSS (calculées par le HUD)
    this.pressFx = {};             // capacité → instant d'appui (animation du bouton)
    this.pads = []; this.prev = {};
    this.touch = false;
    this.onAction = null;          // (action, joueur) appelé à l'appui
    this.onKey = null;             // (event) pour les menus
    this.onPadButton = null;       // (index manette, bouton)
    this.onTouchMode = null;
    this.onPlace = null;           // (x, y) pose d'une construction au doigt
    this.buildMode = () => false;
    this.capture = null;           // réaffectation d'une touche en cours
    window.addEventListener('keydown', e => this.keydown(e));
    window.addEventListener('keyup', e => this.down.delete(e.code));
    window.addEventListener('blur', () => { this.down.clear(); this.releaseTouch(); });
    canvas.addEventListener('mousemove', e => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.in = true; this.mouse.moved = performance.now(); });
    canvas.addEventListener('mouseleave', () => { this.mouse.in = false; });
    canvas.addEventListener('mousedown', e => { this.mouse.buttons = e.buttons; });
    canvas.addEventListener('mouseup', e => { this.mouse.buttons = e.buttons; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => this.pdown(e));
    canvas.addEventListener('pointermove', e => this.pmove(e));
    canvas.addEventListener('pointerup', e => this.pup(e, true));
    canvas.addEventListener('pointercancel', e => this.pup(e, false));
    document.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !this.touch) this.setTouch(true); else if (e.pointerType === 'mouse' && this.touch) this.setTouch(false); }, true);
    document.addEventListener('gesturestart', e => e.preventDefault());
    this.touchAllowed = () => false;
  }
  setTouch(v) { this.touch = v; document.body.classList.toggle('touch', v); if (this.onTouchMode) this.onTouchMode(v); }
  keydown(e) {
    if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    this.down.add(e.code);
    if (this.onKey && this.onKey(e) === true) return;
    if (e.repeat || !this.onAction) return;
    const K = this.getKeys();
    for (const a of ['dash', 'nova', 'over', 'hole', 'pause']) if (K[a].includes(e.code)) this.onAction(a, 0, e.code);
    for (const a of ['dash', 'nova', 'over', 'hole']) if (K['p2' + a].includes(e.code)) this.onAction(a, 1, e.code);
  }
  pdown(e) {
    if (e.pointerType !== 'touch' || !this.touchAllowed() || !this.layout) return;
    const L = this.layout, x = e.clientX, y = e.clientY;
    const grab = () => { try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* rien */ } };
    // 1. boutons de capacités (zone de toucher un peu plus large que le dessin)
    for (const b of L.buttons) {
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 10) { this.pressFx[b.id] = performance.now(); if (this.onAction) this.onAction(b.id, 0); return; }
    }
    // 2. stick de tir
    if (!this.atk.on && Math.hypot(x - L.atk.x, y - L.atk.y) <= L.atk.r * 1.5) {
      Object.assign(this.atk, { on: true, id: e.pointerId, ox: L.atk.x, oy: L.atk.y, x, y, t0: performance.now(), drag: false });
      grab(); return;
    }
    // 3. construction : le doigt place la construction, sauf autour du joystick
    if (this.buildMode() && Math.hypot(x - L.joy.x, y - L.joy.y) > L.joy.r * 1.7) {
      this.placeId = e.pointerId; this.mouse.x = x; this.mouse.y = y; this.mouse.in = true;
      grab(); return;
    }
    // 4. joystick de déplacement : n'importe où dans la moitié gauche, centré sous le pouce
    if (!this.joy.on && x < L.split) {
      Object.assign(this.joy, { on: true, id: e.pointerId, ox: x, oy: y, x, y });
      grab();
    }
  }
  pmove(e) {
    const id = e.pointerId;
    if (this.joy.on && id === this.joy.id) {
      this.joy.x = e.clientX; this.joy.y = e.clientY;
      // le joystick suit le pouce s'il dépasse le bord (pas de blocage en butée)
      const L = this.layout, R = L ? L.joy.r : 56, dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy, l = Math.hypot(dx, dy);
      if (l > R * 1.25) { const k = (l - R * 1.25) / l; this.joy.ox += dx * k; this.joy.oy += dy * k; }
    } else if (this.atk.on && id === this.atk.id) {
      this.atk.x = e.clientX; this.atk.y = e.clientY;
      if (this.layout && Math.hypot(this.atk.x - this.atk.ox, this.atk.y - this.atk.oy) > this.layout.atk.r * 0.28) this.atk.drag = true;
    } else if (id === this.placeId) { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.in = true; }
  }
  pup(e, ok) {
    const id = e.pointerId;
    if (id === this.joy.id) { this.joy.on = false; this.joy.id = null; }
    if (id === this.atk.id && this.atk.on) {
      // simple toucher : courte rafale en visée automatique
      if (ok && !this.atk.drag && performance.now() - this.atk.t0 < 320) this.atk.tap = performance.now() + 450;
      this.atk.on = false; this.atk.id = null;
    }
    if (id === this.placeId) {
      this.placeId = null;
      if (ok && this.onPlace) this.onPlace(e.clientX, e.clientY);
    }
  }
  releaseTouch() { this.joy.on = false; this.joy.id = null; this.atk.on = false; this.atk.id = null; this.atk.tap = 0; this.placeId = null; }
  // Direction visée au stick de tir (null si le stick est relâché ou presque centré)
  touchAim() {
    const a = this.atk;
    if (!a.on || !a.drag) return null;
    const dx = a.x - a.ox, dy = a.y - a.oy, l = Math.hypot(dx, dy);
    return l > 1 ? [dx / l, dy / l] : null;
  }
  touchFire() { return this.atk.on || performance.now() < this.atk.tap; }
  pressed(codes) { for (const c of codes) if (this.down.has(c)) return true; return false; }
  // Manettes : lecture + détection des appuis (fronts montants)
  pollPads() {
    let list = [];
    try { list = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(p => p && p.connected) : []; } catch (e) { list = []; }
    this.pads = list;
    list.forEach((pad, i) => {
      const prev = this.prev[pad.index] || [];
      const now = pad.buttons.map(b => !!(b && b.pressed));
      // Stick gauche dans les menus = croix directionnelle
      now[20] = pad.axes[0] < -0.6; now[21] = pad.axes[0] > 0.6; now[22] = pad.axes[1] < -0.6; now[23] = pad.axes[1] > 0.6;
      this.prev[pad.index] = now;
      for (let j = 0; j < now.length; j++) if (now[j] && !prev[j]) {
        if (this.touch) this.setTouch(false);
        if (this.onPadButton) this.onPadButton(i, j);
      }
    });
  }
  /**
   * Manette associée à un joueur. En coop locale : 2 manettes = une chacun ; 1 manette = J2 (J1 au clavier).
   */
  padFor(pid, coop) {
    const P = this.pads;
    if (!coop) return pid === 0 ? P[0] : null;
    if (P.length >= 2) return P[pid];
    return pid === 1 ? P[0] : null;
  }
  move(pid, coop) {
    const K = this.getKeys();
    const pre = pid === 1 ? 'p2' : '';
    let mx = 0, my = 0;
    if (pid === 0 || coop) {
      const up = K[pre + 'up'], dn = K[pre + 'down'], lf = K[pre + 'left'], rt = K[pre + 'right'];
      // En coop, les flèches sont au J2 : on les retire du J1
      const f = c => !(coop && pid === 0 && c.startsWith('Arrow'));
      if (this.pressed(up.filter(f))) my -= 1;
      if (this.pressed(dn.filter(f))) my += 1;
      if (this.pressed(lf.filter(f))) mx -= 1;
      if (this.pressed(rt.filter(f))) mx += 1;
    }
    const pad = this.padFor(pid, coop);
    if (pad) {
      const b = j => pad.buttons[j] && pad.buttons[j].pressed;
      if (b(12)) my -= 1; if (b(13)) my += 1; if (b(14)) mx -= 1; if (b(15)) mx += 1;
    }
    const kl = Math.hypot(mx, my);
    if (kl > 0) return [mx / kl, my / kl];
    if (pad) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0, m = Math.hypot(ax, ay);
      if (m > 0.2) { const k = Math.min(1, (m - 0.2) / 0.65); return [ax / m * k, ay / m * k]; }
    }
    if (pid === 0 && this.joy.on) {
      const dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy, l = Math.hypot(dx, dy), R = this.layout ? this.layout.joy.r : 56;
      if (l > 6) { const k = Math.min(1, l / (R * 0.8)); return [dx / l * k, dy / l * k]; }
    }
    return [0, 0];
  }
  // Visée au stick droit de la manette (prioritaire sur la souris)
  padAim(pid, coop) {
    const pad = this.padFor(pid, coop);
    if (!pad) return null;
    const ax = pad.axes[2] || 0, ay = pad.axes[3] || 0;
    return Math.hypot(ax, ay) > 0.35 ? [ax, ay] : null;
  }
  vibrate(p, enabled) { if (!enabled || !this.touch) return; try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* rien */ } }
}
