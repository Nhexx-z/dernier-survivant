// Test de bout en bout du mode « Défense de base » : construction à la souris, tir manuel, coupe de bois, vague.
// Usage : node tests/e2e/base.mjs [url]   (le serveur doit tourner)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const URL = process.argv[2] || 'http://localhost:8080';
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => { try { localStorage.setItem('dernier-survivant-save-v2', JSON.stringify({ tutorialDone: true, baseHelp: true, settings: { quality: 'low' } })); } catch (e) { /* rien */ } });
const pg = await ctx.newPage();
pg.on('pageerror', e => errors.push('page: ' + e.message));
pg.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await pg.goto(URL + '/play.html');
await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 90000 });
// mode Défense choisi dans le sélecteur de mode, puis Jouer
await pg.evaluate(() => document.getElementById('bMode').click());
await pg.evaluate(() => document.querySelector('[data-mode="base"]').click());
await pg.evaluate(() => document.getElementById('bPlay').click());
await pg.waitForFunction(() => window.__app.state === 'play' && window.__app.session.view.base, null, { timeout: 30000 });
const r = {};
// construire une barricade : touche 1 puis clic sur le sol devant le survivant
await pg.keyboard.press('Digit1');
const pt = await pg.evaluate(() => { const a = window.__app, p = a.session.view.players[0], o = { x: 0, y: 0 }; a.core.project(p.x + 140, 0, p.y, o); return o; });
await pg.mouse.move(pt.x, pt.y); await pg.waitForTimeout(300);
await pg.mouse.down(); await pg.mouse.up(); await pg.waitForTimeout(400);
r.structs = await pg.evaluate(() => window.__app.session.view.base.structs.length);
await pg.keyboard.press('Escape');
// tir manuel : rien sans clic, des balles en maintenant le clic
await pg.evaluate(() => { const w = window.__app.session.world, p = w.players[0]; w.spawnEnemy('walker', p.x + 260, p.y); });
await pg.waitForTimeout(500);
r.noFire = await pg.evaluate(() => window.__app.session.world.bullets.length);
await pg.mouse.move(pt.x + 60, pt.y); await pg.mouse.down(); await pg.waitForTimeout(900);
r.fire = await pg.evaluate(() => window.__app.session.world.bullets.length + window.__app.session.world.players[0].kills);
await pg.mouse.up();
// couper du bois : touche C maintenue à côté d'un arbre
r.wood0 = await pg.evaluate(() => {
  const w = window.__app.session.world, p = w.players[0];
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) for (const pr of w.props.props(i, j)) if (!pr.gone && (pr.kind === 'tree' || pr.kind === 'pine') && Math.hypot(pr.x, pr.y) < 1300) { p.x = pr.x + pr.solid + p.r + 4; p.y = pr.y; window.__tree = pr; return w.base.wood; }
  return -1;
});
await pg.keyboard.down('KeyC');
await pg.waitForFunction(w0 => window.__app.session.view.base.wood > w0, r.wood0, { timeout: 60000 }).catch(() => {});
await pg.keyboard.up('KeyC');
r.wood1 = await pg.evaluate(() => window.__app.session.view.base.wood);
// lancer la vague tout de suite
await pg.keyboard.press('KeyN'); await pg.waitForTimeout(800);
r.wave = await pg.evaluate(() => { const b = window.__app.session.view.base; return b.wave + ':' + b.phase; });
r.buildBar = await pg.evaluate(() => document.getElementById('buildBar').classList.contains('on'));
await pg.screenshot({ path: new globalThis.URL('./out/base.png', import.meta.url).pathname });
console.log(JSON.stringify(r, null, 1));
const ok = r.structs >= 1 && r.noFire === 0 && r.fire > 0 && r.wood1 > r.wood0 && r.wave.startsWith('1:wave') && r.buildBar;
console.log(ok ? 'OK' : 'ÉCHEC');
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
process.exit(ok && !errors.length ? 0 : 1);
