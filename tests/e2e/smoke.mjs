// Test de bout en bout : chargement, menu, partie solo, armes, montée de niveau, fin de partie.
// Usage : node tests/e2e/smoke.mjs [url]   (le serveur doit tourner)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';

const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

// Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
const pg = await ctx.newPage();
pg.on('pageerror', e => errors.push('page: ' + e.message));
pg.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await pg.goto(URL + '/play.html', { waitUntil: 'domcontentloaded' });
await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
await pg.waitForTimeout(1500);
await pg.screenshot({ path: OUT + 'menu.png' });
const r = {};
await pg.click('#chNext'); await pg.waitForTimeout(600);
await pg.screenshot({ path: OUT + 'menu-char2.png' });
await pg.click('#chPrev'); await pg.waitForTimeout(300);
for (const id of ['bSettings', 'bMulti', 'bCredits', 'bMissions', 'bMaps', 'bShop', 'hProfile']) {
  await pg.click('#' + id); await pg.waitForTimeout(400);
  await pg.screenshot({ path: OUT + 'panel-' + id + '.png' });
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
}
r.home = await pg.evaluate(() => window.__app.overlay);
// Partie solo
await pg.click('#bPlay');
await pg.waitForTimeout(800);
await pg.evaluate(() => {
  const a = window.__app, w = a.session.world, p = w.players[0];
  w.t = 100; p.up.shotgun = 3; p.up.flame = 3; p.up.rocket = 2; p.up.orbit = 2;
  for (let i = 0; i < 30; i++) { const ang = i / 30 * 6.28; w.spawnEnemy(['walker', 'crawler', 'brute', 'walker', 'spitter'][i % 5], p.x + Math.cos(ang) * (160 + (i % 3) * 60), p.y + Math.sin(ang) * (160 + (i % 3) * 60)); }
});
await pg.keyboard.down('KeyD'); await pg.waitForTimeout(700); await pg.keyboard.up('KeyD');
await pg.waitForTimeout(2500);
r.state1 = await pg.evaluate(() => window.__app.state);
await pg.screenshot({ path: OUT + 'play.png' });
if (r.state1 === 'levelup') { await pg.screenshot({ path: OUT + 'levelup.png' }); await pg.keyboard.press('Digit1'); await pg.waitForTimeout(400); }
r.stats = await pg.evaluate(() => { const w = window.__app.session.world, p = w.players[0]; return { kills: p.kills, x: Math.round(p.x), lvl: p.lvl, enemies: w.enemies.length, dmg: Math.round(p.dmgDone) }; });
const clearLv = () => pg.evaluate(() => { const a = window.__app; let n = 0; while (a.state === 'levelup' && n++ < 40) { a.menus.lvLock = 0; a.menus.choose(0); } const w = a.session && a.session.world; if (w) { for (const p of w.players) { p.pendingLv = 0; p.opts = null; } } });
await clearLv();
// Pause puis reprise
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
r.pause = await pg.evaluate(() => window.__app.state);
await pg.screenshot({ path: OUT + 'pause.png' });
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
// Mort → seconde chance → fin de partie
await clearLv();
await pg.evaluate(() => { const a = window.__app; a.save.coins = 500; const w = a.session.world, p = w.players[0]; p.inv = 0; p.ghost = 0; p.hp = 1; w.hitPlayer(p, 999); });
await pg.waitForTimeout(800);
r.revive = await pg.evaluate(() => window.__app.state);
await pg.screenshot({ path: OUT + 'revive.png' });
await pg.click('#rvC'); await pg.waitForTimeout(800);
r.afterRevive = await pg.evaluate(() => window.__app.state + ' hp=' + Math.round(window.__app.session.world.players[0].hp));
await clearLv();
await pg.evaluate(() => { const w = window.__app.session.world, p = w.players[0]; for (const q of w.players) { q.opts = null; q.pendingLv = 0; q.xpNext = 1e9; } p.inv = 0; p.ghost = 0; p.hp = 1; w.hitPlayer(p, 999); });
await pg.waitForTimeout(1200);
r.over = await pg.evaluate(() => window.__app.state);
await pg.screenshot({ path: OUT + 'over.png' });
await pg.click('#oMenu'); await pg.waitForTimeout(800);
r.back = await pg.evaluate(() => window.__app.state + '/' + window.__app.overlay);
// Site
await pg.goto(URL + '/', { waitUntil: 'networkidle' });
await pg.screenshot({ path: OUT + 'site.png', fullPage: false });
await pg.goto(URL + '/leaderboard.html', { waitUntil: 'networkidle' });
await pg.screenshot({ path: OUT + 'leaderboard.png' });
console.log(JSON.stringify(r, null, 1));
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
process.exit(errors.length ? 1 : 0);
