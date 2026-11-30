// Code commun aux pages du site
import '@fontsource/lilita-one/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '../ui/styles.css';
import './site.css';
import { icon, flag } from '../ui/icons.js';
import { rankOf } from '../../../shared/rating.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { SERVER, STATIC_ONLY } from '../net/config.js';
// Thème : réglage enregistré par le jeu, sinon celui du système
(() => {
  let t = 'auto';
  try { t = (JSON.parse(localStorage.getItem('dernier-survivant-save-v2')) || {}).settings?.theme || 'auto'; } catch (e) { /* rien */ }
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
export { STATIC_ONLY };
// Icônes déclarées en HTML : data-ic="nom"
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-ic]')) { el.insertAdjacentHTML('afterbegin', icon(el.dataset.ic) + (el.textContent.trim() ? ' ' : '')); el.removeAttribute('data-ic'); }
}
export async function getJSON(path) {
  if (STATIC_ONLY) throw new Error('static');
  const r = await fetch(SERVER + path);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
export function rankBadge(mmr) { const r = rankOf(mmr); return `<span class="rank" style="background:${r.color}">${icon('shield')} ${r.name}</span>`; }
export { icon, flag, rankOf };
