// Vérification mobile : commandes tactiles à deux doigts (joystick + stick de tir), capacités,
// invite « tourne ton téléphone » en vertical, construction au doigt en défense de base.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [], fails = [];
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'ÉCHEC ') + msg); if (!ok) fails.push(msg); };
const browser = await chromium.launch();

async function open(dev, name) {
  const ctx = await browser.newContext({ ...dev });
  // Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
  await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.tutorialDone = true; s.baseHelp = true; s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push(name + ': ' + e.message));
  await pg.goto(URL + '/play.html');
  await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
  await pg.waitForTimeout(1200);
  const cdp = await ctx.newCDPSession(pg);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  return { ctx, pg, touch };
}
const player = pg => pg.evaluate(() => { const p = window.__app.session.world.players[0]; return { x: p.x, y: p.y, aim: p.input.aim, ax: p.input.ax, dash: p.dashCd }; });
const layout = pg => pg.evaluate(() => window.__app.input.layout);

/* ---------- Paysage : deux doigts ---------- */
{
  const dev = devices['iPhone 13 landscape'], { ctx, pg, touch } = await open(dev, 'paysage');
  await pg.screenshot({ path: OUT + 'mobile-paysage-menu.png' });
  await pg.tap('#bPlay');
  await pg.waitForTimeout(900);
  check(!(await pg.isVisible('#rotate')), 'paysage : pas d\'invite de rotation');
  const L = await layout(pg);
  check(!!L, 'paysage : commandes tactiles disposées');
  const p0 = await player(pg);
  // pouce gauche : joystick vers la droite ; pouce droit : stick de tir tiré vers le haut-gauche
  const jx = dev.viewport.width * 0.2, jy = dev.viewport.height * 0.7;
  await touch('touchStart', [{ x: jx, y: jy, id: 1 }]);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', [{ x: jx + i * 10, y: jy, id: 1 }]); await pg.waitForTimeout(50); }
  await touch('touchStart', [{ x: jx + 50, y: jy, id: 1 }, { x: L.atk.x, y: L.atk.y, id: 2 }]);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', [{ x: jx + 50, y: jy, id: 1 }, { x: L.atk.x - i * 8, y: L.atk.y - i * 6, id: 2 }]); await pg.waitForTimeout(50); }
  await pg.waitForTimeout(800);
  const p1 = await player(pg);
  await pg.screenshot({ path: OUT + 'mobile-paysage-play.png' });
  check(p1.x - p0.x > 40, `paysage : déplacement au joystick (x +${Math.round(p1.x - p0.x)})`);
  check(p1.aim && p1.ax < 0, 'paysage : visée au stick de tir pendant le déplacement');
  await touch('touchEnd', []);
  await pg.waitForTimeout(200);
  check(!(await player(pg)).aim, 'paysage : visée automatique quand on lâche le stick');
  // bouton roulade
  const dash = L.buttons.find(b => b.id === 'dash');
  await touch('touchStart', [{ x: dash.x, y: dash.y, id: 3 }]); await touch('touchEnd', []);
  await pg.waitForTimeout(200);
  check((await player(pg)).dash > 0, 'paysage : bouton roulade');
  // défense de base : choisir une barricade puis la poser au doigt
  await pg.evaluate(() => { const a = window.__app; a.endSession(); a.startBase(false); a.hint = null; });
  await pg.waitForTimeout(800);
  const n0 = await pg.evaluate(() => window.__app.session.view.base.structs.length);
  await pg.tap('#buildBar button[data-b="wall"]');
  const bx = dev.viewport.width * 0.6, by = dev.viewport.height * 0.3;
  await touch('touchStart', [{ x: bx, y: by, id: 4 }]);
  await touch('touchMove', [{ x: bx - 10, y: by, id: 4 }]);
  await pg.waitForTimeout(150);
  await pg.screenshot({ path: OUT + 'mobile-paysage-base.png' });
  await touch('touchEnd', []);
  await pg.waitForTimeout(250);
  check(await pg.evaluate(() => window.__app.session.view.base.structs.length) === n0 + 1, 'base : construction posée au doigt');
  await ctx.close();
}

/* ---------- Vertical : invite de rotation, puis jeu possible quand même ---------- */
{
  const dev = devices['iPhone 13'], { ctx, pg, touch } = await open(dev, 'portrait');
  await pg.screenshot({ path: OUT + 'mobile-portrait-menu.png' });
  await pg.tap('#bPlay');
  await pg.waitForTimeout(800);
  check(await pg.isVisible('#rotate'), 'vertical : invite « tourne ton téléphone »');
  check(await pg.evaluate(() => window.__app.state) === 'pause', 'vertical : partie en pause derrière l\'invite');
  await pg.screenshot({ path: OUT + 'mobile-portrait-rotate.png' });
  await pg.tap('#rotOk');
  await pg.waitForTimeout(400);
  check(await pg.evaluate(() => window.__app.state) === 'play', 'vertical : « Jouer en vertical » reprend la partie');
  const p0 = await player(pg);
  const jx = dev.viewport.width * 0.25, jy = dev.viewport.height * 0.7;
  await touch('touchStart', [{ x: jx, y: jy, id: 1 }]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: jx + i * 10, y: jy, id: 1 }]); await pg.waitForTimeout(60); }
  await pg.waitForTimeout(800);
  const p1 = await player(pg);
  await pg.screenshot({ path: OUT + 'mobile-portrait-play.png' });
  await touch('touchEnd', []);
  check(p1.x - p0.x > 40, `vertical : déplacement au joystick (x +${Math.round(p1.x - p0.x)})`);
  await ctx.close();
}

console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
if (fails.length || errors.length) process.exit(1);
