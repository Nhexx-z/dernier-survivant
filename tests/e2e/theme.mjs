// Captures des interfaces en mode sombre (et crédits en mode clair)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const URL = process.argv[2] || 'http://localhost:8080';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch();
for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

  await ctx.addInitScript(t => { try { localStorage.setItem('dernier-survivant-save-v2', JSON.stringify({ tutorialDone: true, runs: 2, lastDay: new Date().getFullYear() + '-' + (new Date().getMonth() + 1) + '-' + new Date().getDate(), settings: { theme: t } })); } catch (e) { /* rien */ } }, theme);
  // Rendu logiciel (sans GPU) : qualité basse pour garder le test fluide
  await ctx.addInitScript(() => { try { const k = 'dernier-survivant-save-v2'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.settings = Object.assign(s.settings || {}, { quality: 'low' }); localStorage.setItem(k, JSON.stringify(s)); } catch (e) { /* rien */ } });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push(theme + ': ' + e.message));
  await pg.goto(URL + '/play.html');
  await pg.waitForFunction(() => window.__app && window.__app.state === 'menu', null, { timeout: 60000 });
  await pg.waitForTimeout(1200);
  const shots = theme === 'dark' ? ['home', 'bPass', 'bSettings', 'bStats', 'bShop', 'bMode'] : ['bPass'];
  for (const id of shots) {
    if (id !== 'home') { await pg.click('#' + id); await pg.waitForTimeout(500); }
    await pg.screenshot({ path: `${OUT}theme-${theme}-${id}.png` });
    if (id !== 'home') { await pg.keyboard.press('Escape'); await pg.waitForTimeout(300); }
  }
  if (theme === 'dark') {
    await pg.click('#bPlay'); await pg.waitForTimeout(600);
    await pg.evaluate(() => { const w = window.__app.session.world, p = w.players[0]; p.up.shotgun = 7; p.up.might = 1; p.up.flame = 2; p.pendingLv = 1; });
    await pg.waitForTimeout(800);
    await pg.screenshot({ path: OUT + 'theme-dark-levelup.png' });
    await pg.evaluate(() => { const a = window.__app; a.menus.lvLock = 0; a.menus.choose(0); });
    await pg.waitForTimeout(400);
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
    await pg.screenshot({ path: OUT + 'theme-dark-pause.png' });
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(1200);
    await pg.screenshot({ path: OUT + 'theme-dark-hud.png' });
    // Le bouton lune/soleil bascule bien le thème
    await pg.evaluate(() => { const a = window.__app; a.endSession(); a.menus.refreshHome(); a.setState('menu', 'home'); });
    await pg.click('#bSettings'); await pg.click('.tab[data-t="gfx"]'); await pg.click('#setTheme [data-v="light"]'); await pg.waitForTimeout(200);
    console.log('après choix « Clair » dans les réglages :', await pg.evaluate(() => document.documentElement.dataset.theme));
  }
  await ctx.close();
}
console.log('ERREURS :', errors.length ? errors.join('\n') : 'aucune');
await browser.close();
