// Partie locale (solo ou coop sur le même écran) : la simulation tourne dans le navigateur.
// Pas fixe de 30 Hz + interpolation à l'affichage : fluide à 60, 144 ou 240 images par seconde.
import { World } from '../../../shared/world.js';
import { SIM_DT } from '../../../shared/data.js';

const LISTS = ['players', 'enemies', 'bullets', 'flames', 'rockets', 'ebullets', 'gems', 'coins'];

export class LocalSession {
  constructor(o) {
    this.mode = o.mode;
    this.world = new World({ mode: o.mode, map: o.map, seed: (Math.random() * 2 ** 31) | 0, players: o.players, spawnR: o.spawnR });
    const w = this.world;
    w.net = false;
    w.playerById = id => w.player(id);
    this.view = w;
    this.local = true;
    this.acc = 0; this.alpha = 1; this.lerped = false;
    this.localIds = o.players.map(p => p.id);
  }
  get over() { return this.world.over; }
  savePrev() {
    const w = this.world;
    for (const k of LISTS) for (const e of w[k]) { e.px = e.x; e.py = e.y; }
  }
  /**
   * Avance la simulation du temps réel écoulé.
   * @param inputs  Map id → { mx, my, ax, ay, aim }
   * @param blocked true pendant un choix d'amélioration ou la pause
   */
  update(dt, inputs, blocked) {
    const w = this.world, events = [];
    if (blocked || w.over) { this.acc = 0; this.alpha = 1; return events; }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= SIM_DT && steps < 6) {
      this.savePrev();
      for (const [id, inp] of inputs) w.setInput(id, inp);
      w.step(SIM_DT);
      for (const e of w.events) events.push(e);
      w.events.length = 0;
      this.acc -= SIM_DT; steps++;
      if (this.needsChoice() || w.over) { this.acc = 0; break; }
    }
    if (steps >= 6) this.acc = 0;
    this.alpha = Math.min(1, this.acc / SIM_DT);
    return events;
  }
  needsChoice() { for (const p of this.world.players) if (p.opts && this.localIds.includes(p.id)) return p; return null; }
  // Positions interpolées le temps du rendu, puis restaurées
  lerpIn() {
    const a = this.alpha, w = this.world;
    if (a >= 1) return;
    for (const k of LISTS) for (const e of w[k]) {
      if (e.px === undefined) continue;
      e._x = e.x; e._y = e.y;
      e.x = e.px + (e.x - e.px) * a; e.y = e.py + (e.y - e.py) * a;
    }
    this.lerped = true;
  }
  lerpOut() {
    if (!this.lerped) return;
    const w = this.world;
    for (const k of LISTS) for (const e of w[k]) if (e._x !== undefined) { e.x = e._x; e.y = e._y; e._x = undefined; }
    this.lerped = false;
  }
  ability(pid, ab) { return this.world.ability(pid, ab); }
  choose(pid, i) { return this.world.choose(pid, i); }
  reroll(pid) { return this.world.reroll(pid); }
  revive() { return this.world.revive(); }
  drainEvents() { const e = this.world.events.slice(); this.world.events.length = 0; return e; }
}
