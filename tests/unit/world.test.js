import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../shared/world.js';
import { SIM_DT, MAPS } from '../../shared/data.js';

import { botStep } from '../helpers/bot.js';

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

test('progression sans fin : améliorations illimitées quand tout est au maximum', async () => {
  const { World } = await import('../../shared/world.js');
  const { UPGS, INFINITE } = await import('../../shared/data.js');
  const w = new World({ seed: 5, map: 'prairie', mode: 'solo', players: [{ id: 0, ship: 'nova', perm: {} }] });
  const p = w.players[0];
  for (const u of UPGS) p.up[u.id] = u.max;
  for (const k in p.evo) p.evo[k] = true;
  for (const w2 of ['blaster', 'shotgun', 'flame', 'rocket', 'orbit', 'nova', 'bolt']) p.evo[w2] = true;
  const ids = new Set(INFINITE.map(x => x.id));
  const before = w.stats(p).dmg;
  for (let k = 0; k < 40; k++) {
    const opts = w.rollOptions(p);
    assert.equal(opts.length, 3);
    assert.ok(opts.every(o => o.kind === 'inf' && ids.has(o.id)), JSON.stringify(opts));
    p.opts = opts;
    const i = opts.findIndex(o => o.id === 'xdmg');
    w.choose(p.id, i >= 0 ? i : 0);
  }
  assert.ok(w.stats(p).dmg > before, 'les dégâts continuent de monter');
});

test('bonus permanents au-delà du maximum : effet réduit, plafonds respectés, ignorés en classé', async () => {
  const { sanitizePerm } = await import('../../shared/world.js');
  const { permEff, permCost, PERMS } = await import('../../shared/data.js');
  assert.equal(permEff('dmg', 10), 10);
  assert.equal(permEff('dmg', 14), 12);
  assert.ok(permEff('spd', 50) <= 8);
  assert.ok(permEff('ultcd', 99) <= 7.5);
  assert.equal(sanitizePerm({ dmg: 14 }, true).dmg, 10);
  assert.equal(sanitizePerm({ dmg: 14 }).dmg, 12);
  const P = PERMS.find(x => x.id === 'dmg');
  assert.ok(permCost(P, 11) > permCost(P, 10) && isFinite(permCost(P, 200)));
});

test('défense de base : bois, constructions, vagues, barricades cassées, drapeau', async () => {
  const { World } = await import('../../shared/world.js');
  const { BUILD } = await import('../../shared/base.js');
  const w = new World({ mode: 'base', map: 'foret', seed: 11, players: [{ id: 0, ship: 'nova' }] });
  const B = w.base, p = w.players[0];
  assert.equal(B.phase, 'prep');
  // construire : coûte du bois, refusé sans bois ou sur le drapeau
  const wood0 = B.wood;
  assert.equal(B.build(p, 'wall', 120, 0, Math.PI / 2), null);
  assert.equal(B.wood, wood0 - BUILD.wall.wood);
  assert.equal(B.build(p, 'wall', 0, 0, 0), 'drapeau');
  assert.equal(B.build(p, 'wall', 120, 0, Math.PI / 2), 'place');
  // couper du bois : on se place à côté d'un arbre et on maintient [E]
  let tree = null;
  for (let i = -6; i <= 6 && !tree; i++) for (let j = -6; j <= 6 && !tree; j++) for (const pr of w.props.props(i, j)) if (pr.kind === 'tree' || pr.kind === 'pine') { tree = pr; break; }
  assert.ok(tree, 'un arbre existe');
  p.x = tree.x + tree.solid + p.r + 4; p.y = tree.y;
  const before = B.wood;
  for (let k = 0; k < 30 * 4; k++) { w.setInput(0, { mx: 0, my: 0, use: true }); w.step(1 / 30); p.x = tree.x + tree.solid + p.r + 4; p.y = tree.y; if (tree.gone) break; }
  assert.ok(B.wood > before, 'le bois augmente');
  // les vagues arrivent ; un zombie bloqué par une barricade la frappe
  B.timer = 0.01; w.step(1 / 30);
  assert.equal(B.phase, 'wave'); assert.equal(B.wave, 1);
  const s = B.structs[0], hp0 = s.hp;
  p.x = 900; p.y = 900;
  const z = w.spawnEnemy('brute', 300, 0);
  for (let k = 0; k < 30 * 8; k++) { w.setInput(0, { mx: 0, my: 0 }); w.step(1 / 30); if (s.dead) break; }
  assert.ok(s.hp < hp0 || s.dead, 'la barricade a été frappée');
  // le drapeau détruit met fin à la partie
  B.flag.hp = 1; w.spawnEnemy('walker', 40, 0);
  for (let k = 0; k < 30 * 10 && !w.over; k++) { w.setInput(0, { mx: 0, my: 0 }); w.step(1 / 30); }
  assert.ok(w.over, 'partie perdue quand le drapeau tombe');
  void z;
});

test('défense de base : tir manuel (rien sans appui, tir à l\'appui)', async () => {
  const { World } = await import('../../shared/world.js');
  const w = new World({ mode: 'base', map: 'prairie', seed: 2, players: [{ id: 0, ship: 'nova' }] });
  const p = w.players[0];
  w.spawnEnemy('walker', p.x + 150, p.y);
  for (let k = 0; k < 20; k++) { w.setInput(0, { mx: 0, my: 0, ax: 1, ay: 0, aim: true, fire: false }); w.step(1 / 30); }
  assert.equal(w.bullets.length, 0, 'pas de tir automatique');
  for (let k = 0; k < 20; k++) { w.setInput(0, { mx: 0, my: 0, ax: 1, ay: 0, aim: true, fire: true }); w.step(1 / 30); }
  assert.ok(w.bullets.length > 0 || p.kills > 0, 'tir à l\'appui');
});
