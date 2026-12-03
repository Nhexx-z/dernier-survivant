// Direction artistique « Fin d'été » : un monde peint à la main, lumière dorée de fin d'après-midi,
// ombres bleu-violet, végétation dense et vivante. Toutes les couleurs du décor viennent d'ici :
// le sol, l'herbe, les fleurs, les rochers, le feuillage et la lumière partagent la même palette par lieu.
import * as THREE from 'three';

const C = h => new THREE.Color(h);

// Paramètres partagés :
//  ground : terre sombre sous l'herbe, herbe moyenne, herbe claire, zones chaudes (sèches), zones froides (fraîches)
//  soil   : terre des chemins [sombre, moyenne, claire], cailloux
//  grass  : brins [racine, milieu, pointe, pointe chaude, pointe froide], dens = densité, h = hauteur,
//           tall = part de hautes herbes, bare = plaques de terre nue, path = chemins
//  flowers: couleurs des fleurs, espèce de chacune (flora.js) et densité des massifs
//  rock   : roche [ombre froide, moyenne, lumière chaude], mousse [sombre, claire], strates
//  leaf   : feuillage [intérieur, milieu, lumière, reflet], automne (part d'arbres roux)
export const STYLE = {
  prairie: {
    ground: ['#223e1c', '#46722a', '#729636', '#94984a', '#3e6a40'], soil: ['#5e4430', '#8e6a42', '#c09a64'], pebble: '#a89c86',
    grass: { col: ['#1c381c', '#467626', '#a2c24c', '#d6c65a', '#74b468'], dens: 1, h: 1, tall: 0.55, bare: 0.18, path: 1, dry: 0.25 },
    flowers: { cols: ['#fff7ea', '#ffd23a', '#b18cf2', '#ff7656', '#7cc0ff', '#ff9ccb'], sp: [0, 1, 4, 2, 3, 5], dens: 1 },
    rock: { c: ['#3e4456', '#6c7080', '#ab9f88'], moss: ['#35561e', '#6c8c32'], strata: 0.4, mossAmt: 0.8 },
    leaf: { c: ['#1f4a2a', '#3f8a34', '#8fca48', '#e0e676'], autumn: 0.1 },
    bark: ['#4a3426', '#86624a'],
    wind: [0.92, 0.38], windStr: 1,
    motes: 'pollen',
  },
  foret: {
    ground: ['#22361f', '#3a5a26', '#5c7f2e', '#8a7a3a', '#2c5a46'], soil: ['#4a3624', '#7a5a38', '#a8875a'], pebble: '#c8c0a8',
    grass: { col: ['#1a2f1a', '#3b6a28', '#86b446', '#c2b456', '#5aa880'], dens: 0.62, h: 1.15, tall: 0.35, bare: 0.4, path: 1, dry: 0.1, litter: 1 },
    flowers: { cols: ['#f4f0ff', '#8fb8ff', '#ffd45a', '#d98cff'], sp: [0, 4, 1, 5], dens: 0.35 },
    rock: { c: ['#363e4e', '#626a78', '#a29c88'], moss: ['#2c5220', '#5e8a2e'], strata: 0.2, mossAmt: 1 },
    leaf: { c: ['#163a26', '#2e7032', '#74b040', '#cfe070'], autumn: 0.28 },
    bark: ['#3e2c22', '#76563e'],
    wind: [0.8, 0.6], windStr: 0.6,
    motes: 'leaves',
  },
  cimetiere: {
    ground: ['#2e2a2a', '#55553a', '#7c7448', '#8a6a44', '#3f4a52'], soil: ['#3e302a', '#6a5240', '#94785a'], pebble: '#b8b0b8',
    grass: { col: ['#2a2622', '#6a6a3a', '#b8a860', '#d8b070', '#8a9a7a'], dens: 0.75, h: 1.2, tall: 0.6, bare: 0.3, path: 1, dry: 0.8 },
    flowers: { cols: ['#c8a0ff', '#f0e8ff', '#ff8a5a'], sp: [4, 0, 2], dens: 0.22 },
    rock: { c: ['#3a384c', '#666478', '#a89c94'], moss: ['#3c4a2e', '#6a7a48'], strata: 0.25, mossAmt: 0.6 },
    leaf: { c: ['#2a2a2e', '#5a4a3a', '#9a7a4a', '#d8a860'], autumn: 1 },
    bark: ['#3a3236', '#6a5e5e'],
    wind: [0.7, -0.7], windStr: 0.8,
    motes: 'mist',
  },
  desert: {
    ground: ['#9a6238', '#c48a52', '#dcae72', '#d09a58', '#b48a72'], soil: ['#a0683e', '#c88a52', '#f2d0a0'], pebble: '#a05a3a',
    grass: { col: ['#7a5a2a', '#b89a4a', '#e8d28a', '#f2c070', '#c8c890'], dens: 0.16, h: 0.85, tall: 0.2, bare: 0, path: 0, dry: 1 },
    flowers: { cols: ['#ff7aa8', '#ffd060', '#ffffff'], sp: [1, 1, 0], dens: 0.12 },
    rock: { c: ['#7a3e2e', '#b0603c', '#e0a070'], moss: ['#8a8a4a', '#b8b070'], strata: 1, mossAmt: 0 },
    leaf: { c: ['#3a5a2a', '#6a8a3a', '#a8b85a', '#e0e090'], autumn: 0 },
    bark: ['#6a4a32', '#a07a56'],
    wind: [1, 0.15], windStr: 1.2,
    motes: 'dust',
  },
  ville: {
    ground: ['#2f4426', '#4b7430', '#76a03c', '#9aa046', '#3c6a4a'], soil: ['#5a4a3a', '#8a7058', '#b09a80'], pebble: '#b0aaa0',
    grass: { col: ['#22401e', '#4a842a', '#a2cc50', '#cccc60', '#78bc68'], dens: 0.9, h: 0.9, tall: 0.4, bare: 0, path: 0, dry: 0.2 },
    flowers: { cols: ['#fff7ea', '#ffd23a', '#ff9ccb'], sp: [0, 1, 5], dens: 0.3 },
    rock: { c: ['#424a58', '#727884', '#b0a896'], moss: ['#35561e', '#6c8c32'], strata: 0.3, mossAmt: 0.5 },
    leaf: { c: ['#1f4a2a', '#3f8a34', '#8fca48', '#e0e676'], autumn: 0.15 },
    bark: ['#4a3426', '#86624a'],
    asphalt: ['#3a404c', '#525a68', '#6c7482'], walk: ['#a89a88', '#cfc2ae'],
    wind: [0.9, 0.4], windStr: 0.7,
    motes: 'dust',
  },
};

const cache = {};
/** Palette d'un lieu, couleurs converties en THREE.Color (linéaires), mise en cache. */
export function style(id) {
  if (cache[id]) return cache[id];
  const S = STYLE[id] || STYLE.prairie;
  const out = JSON.parse(JSON.stringify(S));
  const conv = v => (typeof v === 'string' && v[0] === '#' ? C(v) : Array.isArray(v) ? v.map(conv) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)])) : v);
  cache[id] = conv(out);
  return cache[id];
}
