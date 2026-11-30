// Jeu d'icônes vectorielles : Lucide (ISC) + icônes propres au jeu, dessinées sur la même grille 24×24 (trait 2 px).
import L from './lucide.gen.js';

const C = {
  // Armes
  'w-pistol': '<path d="M3 8h13l1.5-1.5H21v4h-3l-1 1h-6.5l-1 1.5v4.5H6l1-6H3z"/><path d="M10.5 12.5v1.5"/><path d="M15 8V6"/>',
  'w-shotgun': '<path d="M2 9h15l1-1h4v3h-5l-1.5 1.5H10"/><path d="M10 12.5 8.5 16H5l1.5-3.5H2.5L2 9"/><path d="M12.5 12.5h3"/><path d="M17 8V6.5"/>',
  'w-flame': '<path d="M2 12h9"/><rect x="2" y="9.5" width="7" height="5" rx="1.5"/><path d="M9 11h4l1.5-1v4L13 13H9"/><path d="M18 8c1.5 1.5 3 2.6 3 4.3a3 3 0 0 1-6 0c0-1 .6-1.8 1.3-2.4.2 1 .8 1.6 1.4 1.6.2-1.4-.3-2.4.3-3.5Z"/><path d="M5 14.5V18"/>',
  'w-rocket': L['rocket'],
  'w-saw': '<circle cx="12" cy="12" r="2.5"/><path d="M12 3l2 3.1 3.5-1.3-.4 3.7 3.4 1.5-2.6 2.6 1.9 3.2-3.7.3-.6 3.6-3.5-1.5L9.3 20l-1-3.6-3.7-.5 1.7-3.3L3.8 10l3.4-1.3-.1-3.7 3.4 1.6z"/>',
  'w-nova': '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" stroke-dasharray="3 2.6"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  'w-tesla': L['zap'],
  // Bonus passifs
  'p-might': L['biceps-flexed'], 'p-haste': L['gauge'], 'p-boots': L['footprints'], 'p-heart': L['heart'], 'p-magnet': L['magnet'],
  'p-area': L['expand'], 'p-focus': L['syringe'], 'p-heal': L['briefcase-medical'],
  // Compétences
  'a-dash': L['wind'], 'a-bomb': L['bomb'], 'a-rage': L['flame-kindling'], 'a-tornado': L['tornado'],
  // Monnaies et objets
  coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><path d="M12 9.5v5"/>',
  gem: L['gem'],
  zombie: '<path d="M5 10a7 7 0 0 1 14 0v4.5a3 3 0 0 1-1.5 2.6V20h-11v-2.9A3 3 0 0 1 5 14.5z"/><path d="m8 10 2 2m0-2-2 2"/><circle cx="15.5" cy="11" r="1.6"/><path d="M9 16.5h6"/><path d="M10.5 16.5v1.5M13.5 16.5v1.5"/><path d="M12 3v2.5"/>',
  boss: L['skull'],
  // Lieux
  'm-prairie': L['sprout'], 'm-foret': L['trees'], 'm-ville': L['building-2'], 'm-desert': L['sun'], 'm-cimetiere': L['ghost'],
  // Interface
  swords: L['swords'], heart: L['heart'], 'heart-pulse': L['heart-pulse'], footprints: L['footprints'], magnet: L['magnet'], book: L['book-open'],
  coins: L['coins'], syringe: L['syringe'], dice: L['dice-5'],
};
for (const k in L) if (!C[k]) C[k] = L[k];
export const ICONS = C;

/** Icône SVG en texte (pour le HTML). `cls` : classes CSS supplémentaires. */
export function icon(name, cls = '', title = '') {
  const body = C[name] || C['circle-help'];
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="${title ? 'false' : 'true'}"${title ? ` role="img" aria-label="${title}"` : ''}>${body}</svg>`;
}

/* ---------- Icônes prêtes pour le canvas (HUD) ---------- */
const cache = new Map();
/**
 * Image rasterisée d'une icône pour le HUD.
 * @returns {HTMLImageElement|null} null tant que l'image n'est pas décodée (on la redessine à l'image suivante)
 */
export function iconImg(name, color = '#1f2233', stroke = 2, fill = 'none') {
  const key = name + color + stroke + fill;
  let im = cache.get(key);
  if (!im) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="${fill}" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${C[name] || C['circle-help']}</svg>`;
    im = new Image();
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    cache.set(key, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

/* ---------- Drapeaux (SVG simplifiés, rendus identiques sur tous les systèmes) ---------- */
const bands = (cols, vert = true) => cols.map((c, i) => vert
  ? `<rect x="${i * 30 / cols.length}" y="0" width="${30 / cols.length + 0.2}" height="20" fill="${c}"/>`
  : `<rect x="0" y="${i * 20 / cols.length}" width="30" height="${20 / cols.length + 0.2}" fill="${c}"/>`).join('');
const star = (cx, cy, r, f) => { let p = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; p += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr).toFixed(2) + ' ' + (cy + Math.sin(a) * rr).toFixed(2); } return `<path d="${p}Z" fill="${f}"/>`; };
export const FLAGS = {
  fr: { name: 'France', svg: bands(['#0055a4', '#ffffff', '#ef4135']) },
  be: { name: 'Belgique', svg: bands(['#000000', '#fdda24', '#ef3340']) },
  ch: { name: 'Suisse', svg: '<rect width="30" height="20" fill="#d52b1e"/><rect x="13" y="4" width="4" height="12" fill="#fff"/><rect x="9" y="8" width="12" height="4" fill="#fff"/>' },
  ca: { name: 'Canada', svg: bands(['#d80621', '#ffffff', '#ffffff', '#d80621']) + '<path d="M15 4.5l1.2 2.4 1.6-.6-.5 3.4 1.8-1.6.4 1.2 2-.4-.8 2.2 1 .6-3.6 2.8.4 1.4-3.1-.5v3h-.8v-3l-3.1.5.4-1.4-3.6-2.8 1-.6-.8-2.2 2 .4.4-1.2 1.8 1.6-.5-3.4 1.6.6z" fill="#d80621"/>' },
  lu: { name: 'Luxembourg', svg: bands(['#ed2939', '#ffffff', '#00a1de'], false) },
  ma: { name: 'Maroc', svg: '<rect width="30" height="20" fill="#c1272d"/>' + `<path d="M15 5.2l1.4 4.4h4.6l-3.7 2.7 1.4 4.4L15 14l-3.7 2.7 1.4-4.4-3.7-2.7h4.6z" fill="none" stroke="#006233" stroke-width="0.9"/>` },
  dz: { name: 'Algérie', svg: '<rect width="15" height="20" fill="#006633"/><rect x="15" width="15" height="20" fill="#fff"/><circle cx="15" cy="10" r="5" fill="#d21034"/><circle cx="16.3" cy="10" r="4.1" fill="#fff"/><rect x="15" width="0.1" height="0.1" fill="#fff"/>' + star(18, 10, 2.2, '#d21034') },
  tn: { name: 'Tunisie', svg: '<rect width="30" height="20" fill="#e70013"/><circle cx="15" cy="10" r="5.4" fill="#fff"/><circle cx="15.2" cy="10" r="3.9" fill="#e70013"/><circle cx="16.2" cy="10" r="3.2" fill="#fff"/>' + star(16.5, 10, 2, '#e70013') },
  sn: { name: 'Sénégal', svg: bands(['#00853f', '#fdef42', '#e31b23']) + star(15, 10, 3.2, '#00853f') },
  ci: { name: 'Côte d\'Ivoire', svg: bands(['#f77f00', '#ffffff', '#009e60']) },
  cm: { name: 'Cameroun', svg: bands(['#007a5e', '#ce1126', '#fcd116']) + star(15, 10, 3, '#fcd116') },
  ht: { name: 'Haïti', svg: bands(['#00209f', '#d21034'], false) + '<rect x="11" y="7" width="8" height="6" fill="#fff"/>' },
  us: { name: 'États-Unis', svg: '<rect width="30" height="20" fill="#fff"/>' + Array.from({ length: 7 }, (_, i) => `<rect y="${i * 20 / 6.5}" width="30" height="${20 / 13}" fill="#b22234"/>`).join('') + '<rect width="13" height="10.8" fill="#3c3b6e"/>' + Array.from({ length: 12 }, (_, i) => `<circle cx="${1.8 + (i % 4) * 3.2}" cy="${2 + Math.floor(i / 4) * 3.3}" r="0.7" fill="#fff"/>`).join('') },
  gb: { name: 'Royaume-Uni', svg: '<rect width="30" height="20" fill="#012169"/><path d="M0 0l30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" stroke-width="1.6"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="3.4"/>' },
  es: { name: 'Espagne', svg: '<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>' },
  it: { name: 'Italie', svg: bands(['#009246', '#ffffff', '#ce2b37']) },
  de: { name: 'Allemagne', svg: bands(['#000000', '#dd0000', '#ffce00'], false) },
  pt: { name: 'Portugal', svg: '<rect width="12" height="20" fill="#046a38"/><rect x="12" width="18" height="20" fill="#da291c"/><circle cx="12" cy="10" r="4" fill="#ffe900"/><circle cx="12" cy="10" r="2.4" fill="#da291c"/>' },
  br: { name: 'Brésil', svg: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27 10 15 17.5 3 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.4" fill="#002776"/>' },
  jp: { name: 'Japon', svg: '<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="5.4" fill="#bc002d"/>' },
  nl: { name: 'Pays-Bas', svg: bands(['#ae1c28', '#ffffff', '#21468b'], false) },
  ie: { name: 'Irlande', svg: bands(['#169b62', '#ffffff', '#ff883e']) },
};
export function flag(code, cls = '') {
  const f = FLAGS[code] || FLAGS.fr;
  return `<svg class="flag ${cls}" viewBox="0 0 30 20" role="img" aria-label="${f.name}"><clipPath id="fc"><rect width="30" height="20" rx="2.5"/></clipPath><g clip-path="url(#fc)">${f.svg}</g></svg>`;
}
