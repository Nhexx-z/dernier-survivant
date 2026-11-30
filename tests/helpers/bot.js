// Robot joueur (tests et équilibrage) : fuit les zombies proches en tournant autour de la horde,
// va chercher les cristaux quand c'est calme, fait des roulades en cas de danger, choisit ses améliorations.
const PRIO = ['might', 'haste', 'area', 'heart', 'magnet', 'boots', 'focus'];
export function botStep(w, p, skill = 1) {
  let nx = 0, ny = 0, danger = 0, closest = 1e9;
  for (const e of w.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy;
    if (d2 < 280 * 280) {
      const d = Math.sqrt(d2) || 1, f = 1 / Math.max(d - e.r, 8);
      nx += dx / d * f * 100; ny += dy / d * f * 100; danger += f;
      closest = Math.min(closest, d - e.r);
    }
  }
  for (const b of w.ebullets) { const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy); if (d < 120) { nx += dx / d * 3; ny += dy / d * 3; } }
  let mx = nx - ny * 0.6 * skill, my = ny + nx * 0.6 * skill; // fuite + contournement
  if (danger < 0.04 * skill) {
    let g = null, gd = 1e9;
    for (const q of w.gems) { const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < gd) { gd = d; g = q; } }
    for (const q of w.drops) { const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 - 4e4; if (d < gd) { gd = d; g = q; } }
    if (g) { mx += (g.x - p.x) * 0.02; my += (g.y - p.y) * 0.02; }
  }
  // Rester près du centre (évite de partir à l'infini)
  mx -= p.x * 0.0004; my -= p.y * 0.0004;
  w.setInput(p.id, { mx, my });
  if (skill >= 1 && closest < 26 && p.dashCd <= 0) w.ability(p.id, 'dash');
  if (p.charge >= 100 && danger > 0.15) w.ability(p.id, 'nova');
  if (skill >= 1 && p.abOver <= 0 && danger > 0.2) w.ability(p.id, 'over');
  if (skill >= 1 && p.abHole <= 0 && danger > 0.25) w.ability(p.id, 'hole');
  if (p.opts) {
    let best = 0, bs = -1;
    p.opts.forEach((o, i) => {
      let s = o.kind === 'evo' ? 100 : o.kind === 'filler' ? (o.id === 'heal' && p.hp < p.maxHp * 0.5 ? 30 : 1) : 0;
      if (o.kind === 'up') {
        const owned = p.up[o.id] || 0, isW = ['blaster', 'shotgun', 'flame', 'rocket', 'orbit', 'nova', 'bolt'].includes(o.id);
        s = isW ? (owned ? 40 : 30) : 25 - PRIO.indexOf(o.id) * 2;
        s += o.gain * 5;
      }
      if (s > bs) { bs = s; best = i; }
    });
    w.choose(p.id, best);
  }
}
