import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../shared/world.js';
import { SIM_DT, MAPS } from '../../shared/data.js';

// Petit robot : fuit le zombie le plus proche en tournant, prend la première amélioration.
export function botStep(w, p) {
  let nx = 0, ny = 0;
  for (const e of w.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy;
    if (d2 < 260 * 260) { const d = Math.sqrt(d2) || 1; nx += dx / d / d * 100; ny += dy / d / d * 100; }
  }
  const tx = -p.y * 0.002, ty = p.x * 0.002; // tourne autour de l'origine
  w.setInput(p.id, { mx: nx + ty, my: ny + tx });
  if (p.opts) w.choose(p.id, 0);
  if (p.charge >= 100) w.ability(p.id, 'nova');
}

function run(mode, map, players, seconds, seed = 7) {
  const w = new World({ mode, map, seed, players });
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps && !w.over; i++) {
    for (const p of w.players) if (!p.out && !p.down) botStep(w, p);
    w.step(SIM_DT);
    w.events.length = 0;
  }
  return w;
}

test('solo : la simulation tourne, tue des zombies et fait monter de niveau', () => {
  const w = run('solo', 'prairie', [{ id: 0, ship: 'nova' }], 120);
  const p = w.players[0];
  assert.ok(p.kills > 20, 'kills=' + p.kills);
  assert.ok(p.lvl >= 3, 'lvl=' + p.lvl);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  for (const e of w.enemies) assert.ok(Number.isFinite(e.x) && Number.isFinite(e.hp));
});

test('la simulation est déterministe avec la même graine', () => {
  const a = run('solo', 'foret', [{ id: 0, ship: 'lina' }], 40, 99);
  const b = run('solo', 'foret', [{ id: 0, ship: 'lina' }], 40, 99);
  assert.equal(a.players[0].kills, b.players[0].kills);
  assert.equal(a.enemies.length, b.enemies.length);
  assert.equal(a.players[0].x.toFixed(4), b.players[0].x.toFixed(4));
});

test('toutes les armes tirent et infligent des dégâts', () => {
  for (const w of ['blaster', 'shotgun', 'flame', 'rocket', 'orbit', 'nova', 'bolt']) {
    const world = new World({ mode: 'solo', map: 'prairie', seed: 3, players: [{ id: 0, ship: 'nova' }] });
    const p = world.players[0];
    p.up = { [w]: 3 };
    for (let i = 0; i < 12; i++) world.spawnEnemy('brute', p.x + 90 + (i % 3) * 30, p.y - 40 + i * 8);
    for (let i = 0; i < 90; i++) { world.step(SIM_DT); world.events.length = 0; }
    assert.ok(p.dmgDone > 0, w + ' dmg=' + p.dmgDone);
  }
});

test('évolution proposée quand arme max + bonus', () => {
  const w = new World({ mode: 'solo', map: 'prairie', seed: 5, players: [{ id: 0, ship: 'rex' }] });
  const p = w.players[0];
  p.up.shotgun = 7; p.up.might = 1; p.pendingLv = 1;
  w.prepareLevelUp(p);
  assert.equal(p.opts[0].kind, 'evo');
  assert.equal(p.opts[0].id, 'shotgun');
  w.choose(0, 0);
  assert.ok(p.evo.shotgun);
});

test('limite de 5 armes respectée dans les tirages', () => {
  const w = new World({ mode: 'solo', map: 'prairie', seed: 11, players: [{ id: 0, ship: 'nova' }] });
  const p = w.players[0];
  p.up = { blaster: 1, shotgun: 1, flame: 1, rocket: 1, orbit: 1 };
  for (let i = 0; i < 200; i++) {
    const opts = w.rollOptions(p);
    for (const o of opts) assert.ok(!(o.id === 'nova' || o.id === 'bolt'), 'arme en trop proposée');
  }
});

test('mode compétitif : élimination, classement et fin de partie', () => {
  const players = [0, 1, 2, 3].map(i => ({ id: i, ship: 'nova', slot: i, total: 4 }));
  const w = run('versus', 'prairie', players, 1500);
  assert.ok(w.over, 'la partie doit se terminer');
  const places = w.players.map(p => p.place).sort();
  assert.deepEqual(places, [1, 2, 3, 4]);
  assert.equal(w.players.find(p => p.place === 1).id, w.winner);
  for (const p of w.players) assert.ok(Math.hypot(p.x, p.y) <= w.arena + 1);
});

test('coop : un joueur à terre revient au bout de 10 s', () => {
  const w = new World({ mode: 'coop', map: 'prairie', seed: 2, players: [{ id: 0, ship: 'nova' }, { id: 1, ship: 'orbis' }] });
  const b = w.players[1];
  b.inv = 0; b.hp = 1;
  w.hitPlayer(b, 50);
  assert.ok(b.down && !w.over);
  for (let i = 0; i < 11 / SIM_DT; i++) { w.players[0].inv = 99; w.step(SIM_DT); }
  assert.ok(!b.down, 'J2 doit revenir');
});

test('collisions : on ne traverse pas un rocher', () => {
  const w = new World({ mode: 'solo', map: 'prairie', seed: 1, players: [{ id: 0, ship: 'nova' }] });
  let found = null;
  for (let cx = 2; cx < 40 && !found; cx++) for (const pr of w.props.props(cx, 0)) if (pr.solid > 10) { found = pr; break; }
  assert.ok(found, 'un obstacle solide existe');
  const out = w.props.collide(found.x + 1, found.y, 14, [0, 0]);
  assert.ok(Math.hypot(out[0] - found.x, out[1] - found.y) >= found.solid + 14 - 0.01);
});

test('chaque lieu se simule sans erreur', () => {
  for (const m of MAPS) {
    const w = run('solo', m.id, [{ id: 0, ship: 'titan' }], 30);
    assert.ok(w.t > 0);
  }
});
