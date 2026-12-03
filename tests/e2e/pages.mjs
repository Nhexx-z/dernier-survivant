// Simule le site publié sur GitHub Pages (https://nhexx-z.github.io/dernier-survivant/) à partir de client/dist,
// sans serveur multijoueur : le solo doit marcher, le multijoueur doit afficher un message clair.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const DIST = new globalThis.URL('../../client/dist/', import.meta.url).pathname;
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const BASE = 'https://nhexx-z.github.io/dernier-survivant/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const errors = [], notFound = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

// Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
await ctx.route('https://nhexx-z.github.io/**', async route => {
  const u = new URL(route.request().url());
  if (!u.pathname.startsWith('/dernier-survivant/')) { notFound.push(u.pathname); return route.fulfill({ status: 404, body: 'Not found' }); }
  let p = u.pathname.slice('/dernier-survivant/'.length) || 'index.html';
  if (p.endsWith('/')) p += 'index.html';
  try { const body = await readFile(join(DIST, p)); route.fulfill({ status: 200, body, contentType: MIME[extname(p)] || 'application/octet-stream' }); }
  catch (e) { notFound.push(u.pathname); route.fulfill({ status: 404, body: 'Not found' }); }
});
const pg = await ctx.newPage();
pg.on('pageerror', e => errors.push(e.message));
await pg.goto(BASE, { waitUntil: 'networkidle' });
await pg.screenshot({ path: OUT + 'pages-site.png' });
const sections = await pg.evaluate(() => [...document.querySelectorAll('h2.sec')].map(h => h.textContent));
await pg.mouse.move(640, 400); await pg.mouse.wheel(0, 1000); await pg.waitForTimeout(500);
const scrolled = await pg.evaluate(() => scrollY);
await pg.evaluate(() => scrollTo(0, 0));
await pg.click('text=Jouer gratuitement');
await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
const url = pg.url();
const pickMode = async m => { await pg.click('#bMode'); await pg.click(`[data-mode="${m}"]`); await pg.waitForTimeout(200); };
await pickMode('multi'); await pg.click('#bPlay'); await pg.waitForTimeout(500);
await pg.screenshot({ path: OUT + 'pages-multi.png' });
const multiText = await pg.textContent('#pMulti');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
await pg.click('#bFriends'); await pg.waitForTimeout(300);
const friendsText = await pg.textContent('#pFriends');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
await pickMode('solo'); await pg.click('#bPlay'); await pg.waitForTimeout(1500);
const solo = await pg.evaluate(() => window.__app.state + ' zombies=' + window.__app.session.world.enemies.length);
await pg.goto(BASE + 'leaderboard.html', { waitUntil: 'networkidle' });
const lb = await pg.textContent('#lb');
console.log({ sections, scrolled, url, multiOk: /bientôt disponible/i.test(multiText), friendsOk: /bientôt disponible/i.test(friendsText), solo, leaderboard: lb.trim().slice(0, 70), notFound });
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
