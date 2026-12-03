// Amis et club dans de vrais navigateurs : comptes, demande d'ami en direct, club, invitation dans un salon.
// Usage : node tests/e2e/social.mjs [url]   (le serveur doit tourner)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [], checks = [];
const check = (ok, what) => { checks.push((ok ? 'OK   ' : 'ÉCHEC ') + what); console.log((ok ? 'OK   ' : 'ÉCHEC ') + what); if (!ok) process.exitCode = 1; };
const step = t => console.log('→', t);
const browser = await chromium.launch();
// attend qu'un élément contienne un texte (sondage toutes les 250 ms : le rendu 3D logiciel est lent)
const waitText = (pg, sel, text, ms = 20000) => pg.waitForFunction(([s, t]) => { const e = document.querySelector(s); return !!e && e.textContent.includes(t); }, [sel, text], { timeout: ms, polling: 250 });
const tag = String(Date.now() % 100000);
async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 640 } });
  await ctx.addInitScript(n => { try { localStorage.setItem('dernier-survivant-save-v2', JSON.stringify({ name: n, tutorialDone: true, runs: 1, settings: { quality: 'low' } })); } catch (e) { /* rien */ } }, name);
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push(name + ' page: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
  await pg.goto(URL + '/play.html', { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.__app && window.__app.state === 'menu' && document.getElementById('loading').classList.contains('done'), null, { timeout: 60000 });
  await pg.waitForTimeout(800);
  // création du compte depuis le profil
  await pg.click('#hProfile');
  await pg.click('#pAccount .tab[data-t="reg"]');
  await pg.fill('#aName', name); await pg.fill('#aPass', 'mot-de-passe-' + tag);
  await pg.click('#aGo');
  await pg.waitForFunction(() => window.__app.net.account && window.__app.net.status === 'online', null, { timeout: 15000 });
  await pg.keyboard.press('Escape');
  return pg;
}
const A = await player('Ana' + tag), B = await player('Ben' + tag);
step('comptes créés');
const fail = async e => { console.log('ERREUR', e.message.split('\n')[0]); await A.screenshot({ path: OUT + 'social-fail-A.png' }).catch(() => {}); await B.screenshot({ path: OUT + 'social-fail-B.png' }).catch(() => {}); process.exit(1); };
process.on('unhandledRejection', fail); process.on('uncaughtException', fail);

// Ana ajoute Ben
await A.click('#bFriends');
await A.fill('#fName', 'Ben' + tag); await A.click('#fForm button[type="submit"]');
await waitText(A, '#fList', 'Demandes envoyées');
// Ben voit la demande arriver en direct (pastille sur le bouton Amis) et l'accepte
await B.waitForFunction(() => getComputedStyle(document.getElementById('fBadge')).display !== 'none', null, { timeout: 20000, polling: 250 });
check(true, 'pastille de demande d\'ami en direct');
await B.click('#bFriends');
await B.click('[data-acc]');
await waitText(B, '#fList', 'Amis · 1');
check((await B.textContent('#fList')).includes('Ana' + tag), 'amis : Ana apparaît chez Ben');
await waitText(A, '#fList', 'Amis · 1'); // la liste d'Ana se met à jour seule (notification du serveur)
check(/En ligne/.test(await A.textContent('#fList')), 'amis : Ben affiché « En ligne » chez Ana');
await A.screenshot({ path: OUT + 'social-amis.png' });
await A.keyboard.press('Escape'); await B.keyboard.press('Escape');

// Ana crée un club, Ben le trouve et le rejoint
step('club');
await A.click('#bClub');
await A.fill('#cName', 'Club ' + tag); await A.fill('#cDesc', 'Survivants du test');
await A.click('#cNew button[type="submit"]');
await A.waitForSelector('.clubcard', { timeout: 20000 });
step('Ben cherche le club');
await B.click('#bClub');
await B.waitForSelector('#cQ', { timeout: 20000 });
await B.fill('#cQ', tag); await B.click('#cSearch button[type="submit"]');
await B.waitForFunction(t => { const r = document.getElementById('cRes'); return r && r.querySelectorAll('[data-cj]').length === 1 && r.textContent.includes('Club ' + t); }, tag, { timeout: 20000, polling: 250 });
step('Ben rejoint');
await B.click('[data-cj]');
await B.waitForSelector('.clubcard', { timeout: 20000 });
check((await B.textContent('#cList')).includes('Ana' + tag), 'club : Ben voit Ana (chef) dans le club');
await waitText(A, '#cList', 'Ben' + tag);
check(true, 'club : la liste d\'Ana se met à jour quand Ben arrive');
await B.screenshot({ path: OUT + 'social-club.png' });
await A.keyboard.press('Escape'); await B.keyboard.press('Escape');

step('salon et invitation');
// Ben crée un salon et invite Ana depuis le salon ; Ana rejoint depuis la notification
await B.click('#bMode'); await B.click('[data-mode="multi"]'); await B.click('#bPlay');
await B.waitForFunction(() => window.__app.net.status === 'online', null, { timeout: 20000, polling: 250 });
await B.click('#cCoop');
await B.waitForFunction(() => window.__app.net.room, null, { timeout: 20000, polling: 250 });
await B.click('#lInvite');
await B.click('#pFriends [data-inv]');
const join = A.locator('.toast.act button');
await join.waitFor({ timeout: 20000 });
const invText = await A.textContent('.toast.act');
await join.click(); // cliquer avant la capture : la capture en rendu logiciel est lente
check(invText.includes('Ben' + tag), 'invitation reçue par Ana');
await A.waitForFunction(() => window.__app.net.room && window.__app.net.room.players.length === 2, null, { timeout: 20000, polling: 250 });
check(await A.evaluate(() => window.__app.overlay) === 'pLobby', 'Ana est dans le salon de Ben');
await A.screenshot({ path: OUT + 'social-salon.png' });

console.log(checks.join('\n'));
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
