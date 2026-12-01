// Vérification mobile : portrait et paysage, menu + partie avec commandes tactiles.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch();
for (const [name, dev] of [['portrait', devices['iPhone 13']], ['paysage', devices['iPhone 13 landscape']]]) {
  const ctx = await browser.newContext({ ...dev });

  // Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
  await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push(name + ': ' + e.message));
  await pg.goto(URL + '/play.html');
  await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
  await pg.waitForTimeout(1500);
  await pg.screenshot({ path: OUT + 'mobile-' + name + '-menu.png' });
  await pg.tap('#bPlay');
  await pg.waitForTimeout(800);
  // Joystick : on glisse le doigt vers la droite
  const box = { x: dev.viewport.width * 0.35, y: dev.viewport.height * 0.6 };
  const cdp = await ctx.newCDPSession(pg);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
  for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + i * 10, y: box.y }] }); await pg.waitForTimeout(80); }
  await pg.waitForTimeout(900);
  const moved = await pg.evaluate(() => Math.round(window.__app.session.world.players[0].x));
  await pg.screenshot({ path: OUT + 'mobile-' + name + '-play.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  console.log(name, 'déplacement tactile x =', moved, '· mode tactile :', await pg.evaluate(() => window.__app.input.touch));
  await ctx.close();
}
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
