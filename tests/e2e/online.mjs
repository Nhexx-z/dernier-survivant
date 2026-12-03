// Test de bout en bout du multijoueur dans de vrais navigateurs : deux joueurs, salon privé, partie, synchronisation.
// Usage : node tests/e2e/online.mjs [url]   (le serveur doit tourner)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch();
async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

  await ctx.addInitScript(n => { try { localStorage.setItem('dernier-survivant-save-v2', JSON.stringify({ name: n, tutorialDone: true, runs: 1 })); } catch (e) { /* rien */ } }, name);
  // Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
  await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push(name + ' page: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
  await pg.goto(URL + '/play.html', { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
  return pg;
}
// Jouer en mode « En ligne » : sélecteur de mode puis bouton Jouer
const openMulti = async pg => { await pg.click('#bMode'); await pg.click('[data-mode="multi"]'); await pg.click('#bPlay'); };
const r = {};
const A = await player('Alice'), B = await player('Bob');
// Alice crée un salon coop
await openMulti(A);
await A.waitForFunction(() => window.__app.net.status === 'online', null, { timeout: 15000 });
await A.click('#cCoop');
await A.waitForFunction(() => window.__app.net.room, null, { timeout: 8000 });
const code = await A.evaluate(() => window.__app.net.room.code);
r.code = code;
await A.screenshot({ path: OUT + 'online-lobby.png' });
// Bob rejoint avec le code
await openMulti(B);
await B.waitForFunction(() => window.__app.net.status === 'online', null, { timeout: 15000 });
await B.fill('#joinCode', code);
await B.click('#bJoin');
await B.waitForFunction(() => window.__app.net.room && window.__app.net.room.players.length === 2, null, { timeout: 8000 });
await B.click('#lReady');
await A.waitForFunction(() => window.__app.net.room.players.every(p => p.ready || p.host), null, { timeout: 8000 });
await A.screenshot({ path: OUT + 'online-lobby2.png' });
await A.click('#lStart');
await A.waitForFunction(() => window.__app.session && window.__app.session.net, null, { timeout: 15000 });
await B.waitForFunction(() => window.__app.session && window.__app.session.net, null, { timeout: 15000 });
await A.waitForTimeout(1500);
// Bob se déplace vers la droite : Alice doit le voir bouger
const pos = pg => pg.evaluate(() => { const a = window.__app, v = a.session.view; return v.players.map(p => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), me: p.id === a.me })); });
const bBefore = (await pos(A)).find(p => !p.me);
await B.keyboard.down('KeyD'); await B.waitForTimeout(1500); await B.keyboard.up('KeyD');
await A.waitForTimeout(800);
const bAfter = (await pos(A)).find(p => !p.me);
r.bobMovedSeenByAlice = bAfter.x - bBefore.x;
r.enemiesA = await A.evaluate(() => window.__app.session.view.enemies.length);
r.enemiesB = await B.evaluate(() => window.__app.session.view.enemies.length);
r.rtt = Math.round(await A.evaluate(() => window.__app.net.rtt));
await A.waitForTimeout(2500);
await A.screenshot({ path: OUT + 'online-play-A.png' });
await B.screenshot({ path: OUT + 'online-play-B.png' });
// Bob quitte : Alice reçoit la notification
await B.evaluate(() => { window.__app.net.leaveRoom(); window.__app.endSession(); });
await A.waitForTimeout(4000);
r.playersAfterLeave = await A.evaluate(() => window.__app.session.view.players.length);
r.snapPlayersAfterLeave = await A.evaluate(() => window.__app.session.snaps.at(-1).players.length);
r.toasts = await A.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent));
console.log(JSON.stringify(r, null, 1));
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
process.exit(errors.length || r.bobMovedSeenByAlice < 80 ? 1 : 0);
