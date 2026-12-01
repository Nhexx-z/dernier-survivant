// Génère les captures d'écran du site (client/public/img) à partir du vrai jeu.
// Usage : node scripts/screenshots.mjs [url]   (le serveur doit tourner)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('../client/public/img/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('dernier-survivant-save-v2', JSON.stringify({ name: 'Survivant', tutorialDone: true, runs: 3, coins: 1240, gems: 12, alvl: 6, axp: 120, ships: ['nova', 'orbis', 'lina', 'rex'], ship: 'orbis', settings: { quality: 'high', autoQ: false } })); } catch (e) { /* rien */ } });
const pg = await ctx.newPage();
await pg.goto(URL + '/play.html');
await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 180000 });
await pg.waitForTimeout(9000);
await pg.screenshot({ path: OUT + 'shot-menu.jpg', type: 'jpeg', quality: 82, timeout: 180000 });
// Partie : horde en prairie
await pg.evaluate(() => { const a = window.__app; a.save.map = 'prairie'; a.startLocal(false); });
await pg.waitForTimeout(500);
await pg.evaluate(() => {
  const a = window.__app, w = a.session.world, p = w.players[0];
  w.t = 140; p.up = { flame: 4, shotgun: 3, orbit: 3, rocket: 2 }; p.lvl = 9; p.xpNext = 1e9; p.inv = 99; p.kills = 312; p.combo = 48;
  for (let i = 0; i < 70; i++) { const ang = i / 70 * 6.28 * 3, d = 170 + (i % 7) * 45; w.spawnEnemy(['walker', 'crawler', 'brute', 'walker', 'spitter', 'giant'][i % 6], p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d * 0.8); }
});
for (let i = 0; i < 12; i++) { await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.session.world.step(1 / 30); }); await pg.waitForTimeout(80); }
await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.banner = null; a.hint = null; a.setState('play', null); });
await pg.waitForTimeout(7000);
await pg.screenshot({ path: OUT + 'shot-play.jpg', type: 'jpeg', quality: 82, timeout: 180000 });
// Nuit au cimetière
await pg.evaluate(() => { const a = window.__app; a.endSession(); a.save.map = 'cimetiere'; a.startLocal(false); });
await pg.waitForTimeout(500);
await pg.evaluate(() => {
  const a = window.__app, w = a.session.world, p = w.players[0];
  w.t = 200; p.up = { blaster: 5, shotgun: 3, bolt: 3, nova: 2 }; p.xpNext = 1e9; p.inv = 99;
  for (let i = 0; i < 45; i++) { const ang = i / 45 * 6.28 * 2, d = 200 + (i % 5) * 60; w.spawnEnemy(['walker', 'brute', 'crawler', 'giant'][i % 4], p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d * 0.8); }
  w.spawnEnemy('boss', p.x + 260, p.y - 120);
});
for (let i = 0; i < 10; i++) { await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.session.world.step(1 / 30); }); await pg.waitForTimeout(80); }
await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.banner = null; a.setState('play', null); });
await pg.waitForTimeout(7000);
await pg.screenshot({ path: OUT + 'shot-night.jpg', type: 'jpeg', quality: 82, timeout: 180000 });
// Défense de base : barricades, tourelles, horde qui attaque
await pg.evaluate(() => { const a = window.__app; a.endSession(); a.save.map = 'foret'; a.startBase(false); a.hint = null; });
await pg.waitForTimeout(800);
await pg.evaluate(() => {
  const a = window.__app, w = a.session.world, B = w.base, p = w.players[0];
  B.wood = 999; p.xpNext = 1e9; p.inv = 99;
  for (let i = -3; i <= 3; i++) B.build(p, i % 2 ? 'wall2' : 'wall', i * 72, -210, 0);
  for (let i = -1; i <= 1; i++) B.build(p, 'wall', 250, -130 + i * 72, Math.PI / 2);
  B.build(p, 'turret', 140, -120, 0); B.build(p, 'turret', -140, -120, 0); B.build(p, 'spikes', 0, -300, 0); B.build(p, 'spikes', -90, -300, 0);
  B.timer = 0.01; w.step(1 / 30);
  for (let i = 0; i < 30; i++) w.spawnEnemy(['walker', 'crawler', 'brute', 'walker'][i % 4], -260 + (i % 10) * 55, -380 - Math.floor(i / 10) * 60);
  a.selectBuild('turret'); a.input.mouse.x = 1150; a.input.mouse.y = 560; a.input.mouse.in = true;
});
for (let i = 0; i < 16; i++) { await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.session.world.step(1 / 30); }); await pg.waitForTimeout(60); }
await pg.evaluate(() => { const a = window.__app; for (const p of a.session.world.players) { p.opts = null; p.pendingLv = 0; } a.banner = null; a.setState('play', null); });
await pg.waitForTimeout(7000);
await pg.screenshot({ path: OUT + 'shot-base.jpg', type: 'jpeg', quality: 82, timeout: 180000 });
await browser.close();
console.log('captures écrites dans', OUT);
