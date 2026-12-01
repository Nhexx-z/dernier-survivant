// Données du jeu, partagées entre le client et le serveur.
// Aucune dépendance au DOM : ce fichier est importé tel quel par Node.js.

export const TAU = Math.PI * 2;
export const SIM_HZ = 30;
export const SIM_DT = 1 / SIM_HZ;

/* ---------- Survivants ---------- */
// Les identifiants sont ceux des versions précédentes (compatibilité des sauvegardes).
export const SHIPS = [
  { id: 'nova',  name: 'Maxime', icon: 'cap',     color: '#3f8efc', cost: 0,    gems: 0,  hp: 0,  spd: 1,    start: { blaster: 1 },             desc: 'Équilibré. Commence avec le pistolet.' },
  { id: 'orbis', name: 'Hugo',   icon: 'gift',    color: '#c4161c', cost: 400,  gems: 0,  hp: 20, spd: 1,    start: { blaster: 1, orbit: 1 },   desc: 'Bonnet de Noël vissé sur la tête. Pistolet et scies circulaires. +20 PV.' },
  { id: 'volt',  name: 'Marquis', icon: 'goggles', color: '#ffc93c', cost: 800,  gems: 0,  hp: 0,  spd: 1.12, start: { blaster: 1, bolt: 1 },    desc: 'Pistolet et bobine Tesla. +12 % de vitesse.' },
  { id: 'titan', name: 'Gaston', icon: 'beard',   color: '#ff7a3d', cost: 1400, gems: 0,  hp: 60, spd: 0.92, start: { blaster: 1, nova: 1 },    desc: 'Pistolet et onde explosive. +60 PV, plus lent.' },
  { id: 'rex',   name: 'Rex',    icon: 'helmet',  color: '#6d8b3a', cost: 0,    gems: 25, hp: 30, spd: 1,    start: { shotgun: 1 },             desc: 'Ancien soldat. Fusil à pompe qui repousse tout. +30 PV.' },
  { id: 'lina',  name: 'Lina',   icon: 'flame',   color: '#ff5a5f', cost: 0,    gems: 40, hp: 10, spd: 1.06, start: { flame: 1 },               desc: 'Pompière déchaînée. Le lance-flammes fait brûler les hordes.' },
];
export const shipById = id => SHIPS.find(s => s.id === id) || SHIPS[0];

// Apparence 3D de chaque survivant
export const LOOKS = {
  nova:  { shirt: '#3f8efc', pants: '#2f3d5c', hair: '#5d4037', skin: '#ffcc99', hat: 'cap', hatColor: '#e53935', shoes: '#3b3b3b' },
  orbis: { shirt: '#9c5cf0', pants: '#3d3a5c', hair: '#ff7043', skin: '#f1c27d', hairStyle: 'pony', shoes: '#ffffff' },
  volt:  { shirt: '#ffc93c', pants: '#37474f', hair: '#212121', skin: '#c68642', goggles: true, hairStyle: 'spiky', shoes: '#e53935' },
  titan: { shirt: '#ff7a3d', pants: '#4e342e', hair: '#4e342e', skin: '#e0ac69', beard: true, big: true, hairStyle: 'short', shoes: '#3e2723' },
  rex:   { shirt: '#6d8b3a', pants: '#4e4a3a', hair: '#3e2723', skin: '#d7a77a', hat: 'helmet', hatColor: '#4b5d2a', beard: true, shoes: '#2e2a22' },
  lina:  { shirt: '#ffb300', pants: '#37474f', hair: '#e53935', skin: '#ffd5b0', hairStyle: 'pony', goggles: true, shoes: '#263238' },
};

/* ---------- Bonus permanents (boutique solo) ---------- */
export const PERMS = [
  { id: 'dmg',    icon: 'swords',   name: 'Puissance',    desc: '+10 % de dégâts',                  max: 10, base: 40 },
  { id: 'hp',     icon: 'heart',    name: 'Vitalité',     desc: '+20 PV max',                      max: 10, base: 40 },
  { id: 'spd',    icon: 'footprints', name: 'Agilité',    desc: '+6 % de vitesse',                 max: 5,  base: 60 },
  { id: 'regen',  icon: 'heart-pulse', name: 'Régénération', desc: '+0,4 PV par seconde',          max: 5,  base: 80 },
  { id: 'magnet', icon: 'magnet',   name: 'Attraction',   desc: '+25 % de portée de ramassage',     max: 5,  base: 50 },
  { id: 'xp',     icon: 'book',     name: 'Sagesse',      desc: '+10 % d\'expérience',              max: 5,  base: 70 },
  { id: 'greed',  icon: 'coins',    name: 'Avarice',      desc: '+20 % de pièces',                  max: 5,  base: 60 },
  { id: 'ultcd',  icon: 'syringe',  name: 'Adrénaline',   desc: '-8 % de recharge des compétences', max: 5,  base: 90 },
  { id: 'reroll', icon: 'dice',     name: 'Relance',      desc: '+1 relance par partie',            max: 3,  base: 120 },
];
// Au-delà du maximum, chaque niveau « étoile » rapporte la moitié de l'effet, sans fin (sauf plafonds ci-dessous).
export const PERM_CAP = { spd: 8, ultcd: 7.5, reroll: 6 };
export function permEff(id, lvl) {
  const P = PERMS.find(x => x.id === id);
  if (!P || !(lvl > 0)) return 0;
  let v = Math.min(lvl, P.max) + Math.max(0, lvl - P.max) * 0.5;
  if (PERM_CAP[id]) v = Math.min(v, PERM_CAP[id]);
  return v;
}
export const permCapped = (P, lvl) => !!PERM_CAP[P.id] && permEff(P.id, lvl) >= PERM_CAP[P.id];
export const permCost = (p, lvl) => Math.round(p.base * Math.pow(1.6, Math.min(lvl, p.max)) * (1 + 0.3 * Math.max(0, lvl - p.max)));

/* ---------- Armes ---------- */
export const W = {
  blaster: l => ({ dmg: 12 + 4 * (l - 1), cd: Math.max(0.16, 0.5 - 0.045 * (l - 1)), n: 1 + Math.floor(l / 3), pierce: l >= 7 ? 2 : (l >= 4 ? 1 : 0) }),
  orbit:   l => ({ dmg: 8 + 5 * l, n: 1 + l, rad: 62 + 8 * l }),
  nova:    l => ({ dmg: 14 + 9 * l, rad: 95 + 18 * l, cd: Math.max(1.2, 3.4 - 0.32 * l) }),
  bolt:    l => ({ dmg: 20 + 10 * l, n: l, cd: Math.max(0.6, 2.2 - 0.24 * l) }),
  shotgun: l => ({ dmg: 8 + 3 * l, n: 5 + l, spread: 0.55 + 0.03 * l, cd: Math.max(0.55, 1.15 - 0.08 * l) }),
  flame:   l => ({ dmg: 2 + 1.2 * l, burn: 6 + 4 * l, cone: 0.22 + 0.02 * l, len: 1 + 0.06 * l }),
  rocket:  l => ({ dmg: 30 + 14 * l, n: 1 + Math.floor((l - 1) / 2), rad: 70 + 8 * l, cd: Math.max(1.4, 2.8 - 0.18 * l) }),
};
const f1 = v => v.toFixed(1).replace('.', ',');
export const UPGS = [
  { id: 'blaster', icon: 'w-pistol',  name: 'Pistolet', max: 8, weapon: true, info: 'Tire sur le zombie le plus proche (ou là où tu vises).',
    show: l => { const s = W.blaster(l); return { 'Dégâts': s.dmg, 'Tirs/s': f1(1 / s.cd), 'Balles': s.n, 'Perforation': s.pierce }; } },
  { id: 'shotgun', icon: 'w-shotgun', name: 'Fusil à pompe', max: 7, weapon: true, info: 'Rafale de plombs à courte portée qui repousse les zombies.',
    show: l => { const s = W.shotgun(l); return { 'Dégâts/plomb': s.dmg, 'Plombs': s.n, 'Recharge': s.cd.toFixed(2).replace('.', ',') + ' s' }; } },
  { id: 'flame', icon: 'w-flame', name: 'Lance-flammes', max: 7, weapon: true, info: 'Crache un cône de feu. Les zombies touchés brûlent.',
    show: l => { const s = W.flame(l); return { 'Dégâts': f1(s.dmg), 'Brûlure/s': s.burn, 'Portée': '+' + Math.round((s.len - 1) * 100) + ' %' }; } },
  { id: 'rocket', icon: 'w-rocket', name: 'Lance-roquettes', max: 7, weapon: true, info: 'Roquettes à tête chercheuse qui explosent en zone.',
    show: l => { const s = W.rocket(l); return { 'Dégâts': s.dmg, 'Roquettes': s.n, 'Explosion': s.rad, 'Recharge': f1(s.cd) + ' s' }; } },
  { id: 'orbit', icon: 'w-saw', name: 'Scies circulaires', max: 7, weapon: true, info: 'Des scies tournent autour de toi.',
    show: l => { const s = W.orbit(l); return { 'Dégâts': s.dmg, 'Scies': s.n, 'Rayon': s.rad }; } },
  { id: 'nova', icon: 'w-nova', name: 'Onde explosive', max: 7, weapon: true, info: 'Explosion autour de toi qui repousse les zombies.',
    show: l => { const s = W.nova(l); return { 'Dégâts': s.dmg, 'Rayon': s.rad, 'Recharge': f1(s.cd) + ' s' }; } },
  { id: 'bolt', icon: 'w-tesla', name: 'Bobine Tesla', max: 7, weapon: true, info: 'Des éclairs sautent de toi vers les zombies.',
    show: l => { const s = W.bolt(l); return { 'Dégâts': s.dmg, 'Éclairs': s.n, 'Recharge': f1(s.cd) + ' s' }; } },
  { id: 'might',  icon: 'p-might',  name: 'Force',           max: 5, info: 'Augmente tous les dégâts.',            show: l => ({ 'Dégâts': '+' + 15 * l + ' %' }) },
  { id: 'haste',  icon: 'p-haste',  name: 'Gâchette rapide', max: 5, info: 'Toutes les armes tirent plus vite.',   show: l => ({ 'Vitesse d\'attaque': '+' + 10 * l + ' %' }) },
  { id: 'boots',  icon: 'p-boots',  name: 'Baskets',         max: 5, info: 'Tu cours plus vite.',                  show: l => ({ 'Vitesse': '+' + 10 * l + ' %' }) },
  { id: 'heart',  icon: 'p-heart',  name: 'Cœur',            max: 5, info: '+25 PV max et soigne 25 PV.',          show: l => ({ 'PV max': '+' + 25 * l }) },
  { id: 'magnet', icon: 'p-magnet', name: 'Aimant',          max: 5, info: 'Ramasse les cristaux de plus loin.',   show: l => ({ 'Portée': '+' + 40 * l + ' %' }) },
  { id: 'area',   icon: 'p-area',   name: 'Ampleur',         max: 5, info: 'Zones d\'effet plus grandes.',         show: l => ({ 'Zone': '+' + 15 * l + ' %' }) },
  { id: 'focus',  icon: 'p-focus',  name: 'Adrénaline',      max: 5, info: 'Compétences rechargées plus vite.',
    show: l => ({ 'Recharge compétences': '-' + 10 * l + ' %', 'Charge Méga-Bombe': '+' + 15 * l + ' %' }) },
];
export const UPG = Object.fromEntries(UPGS.map(u => [u.id, u]));
export const WEAPON_IDS = UPGS.filter(u => u.weapon).map(u => u.id);
export const MAX_WEAPONS = 5;
export const FILLERS = [
  { id: 'heal', icon: 'p-heal', name: 'Soins',  info: 'Récupère 40 % de tes PV.', filler: true },
  { id: 'gold', icon: 'coin',   name: 'Trésor', info: '+15 pièces à la fin de la partie.', filler: true },
];
// Améliorations sans limite : proposées quand tout est au maximum (et de temps en temps après le niveau 20)
export const INFINITE = [
  { id: 'xdmg',  icon: 'p-might',  name: 'Puissance',   info: '+8 % de dégâts.' },
  { id: 'xrate', icon: 'p-haste',  name: 'Cadence',     info: '+6 % de vitesse d\'attaque.' },
  { id: 'xhp',   icon: 'p-heart',  name: 'Vigueur',     info: '+20 PV max et soigne 20 PV.' },
  { id: 'xarea', icon: 'p-area',   name: 'Démesure',    info: '+8 % de zone d\'effet.' },
  { id: 'xmag',  icon: 'p-magnet', name: 'Attraction',  info: '+15 % de portée de ramassage.' },
];
export const INF = Object.fromEntries(INFINITE.map(u => [u.id, u]));
// Évolutions : arme au niveau max + bonus associé → version surpuissante
export const EVOS = {
  blaster: { need: 'haste',  name: 'Mitrailleuse',       info: 'Cadence ×2, +2 balles et perforation +1.' },
  shotgun: { need: 'might',  name: 'Tromblon',           info: '+60 % de plombs qui transpercent 2 zombies.' },
  flame:   { need: 'area',   name: 'Souffle du dragon',  info: 'Portée +60 % et brûlure doublée.' },
  rocket:  { need: 'focus',  name: 'Essaim de missiles', info: 'Trois fois plus de roquettes.' },
  orbit:   { need: 'heart',  name: 'Scies infernales',   info: '+3 scies et +50 % de dégâts.' },
  nova:    { need: 'magnet', name: 'Supernova',          info: 'Rayon +40 % et dégâts +60 %.' },
  bolt:    { need: 'boots',  name: 'Tempête',            info: 'Deux fois plus d\'éclairs.' },
};

/* ---------- Zombies ---------- */
// La taille varie pour chaque zombie : plus gros = plus de PV, plus lent, plus d'XP.
export const ZT = {
  walker:  { n: 0, name: 'Zombie',     hp: 10,   spd: 72,  r: 12, dmg: 8,  xp: 1,  skin: '#9ccc65', shirt: '#5c6bc0', pants: '#3b4a6b', hair: '#4e342e', smin: 0.75, smax: 1.35 },
  crawler: { n: 1, name: 'Rampant',    hp: 7,    spd: 128, r: 9,  dmg: 6,  xp: 1,  skin: '#b5d96b', shirt: '#ff7043', pants: '#5d4037', hair: '#3e2723', smin: 0.8,  smax: 1.2 },
  brute:   { n: 2, name: 'Costaud',    hp: 80,   spd: 46,  r: 19, dmg: 16, xp: 4,  skin: '#8bc34a', shirt: '#8d6e63', pants: '#3e3e3e', hair: '#212121', smin: 0.9,  smax: 1.3, fat: true },
  spitter: { n: 3, name: 'Cracheur',   hp: 26,   spd: 58,  r: 12, dmg: 8,  xp: 3,  skin: '#c0ca33', shirt: '#8e24aa', pants: '#4a3b2a', hair: '#33691e', smin: 0.9,  smax: 1.15, shooter: true },
  giant:   { n: 4, name: 'Géant',      hp: 260,  spd: 38,  r: 27, dmg: 24, xp: 10, skin: '#7cb342', shirt: '#e65100', pants: '#2f3b52', hair: '#3e2723', smin: 0.95, smax: 1.2, fat: true },
  boss:    { n: 5, name: 'Mastodonte', hp: 1200, spd: 56,  r: 42, dmg: 28, xp: 40, skin: '#689f38', shirt: '#37474f', pants: '#222222', hair: '#1b1b1b', smin: 1,    smax: 1,   fat: true, shooter: true, boss: true },
};
export const ZT_BY_N = Object.keys(ZT);

/* ---------- Compétences ---------- */
export const ABIL = [
  { id: 'dash', icon: 'a-dash',    name: 'Roulade',    col: '#4aa8ff', desc: 'Esquive tout, intouchable un instant.' },
  { id: 'nova', icon: 'a-bomb',    name: 'Méga-Bombe', col: '#ffcb3d', desc: 'Se charge en tuant. Pulvérise l\'écran.' },
  { id: 'over', icon: 'a-rage',    name: 'Rage',       col: '#ff4f5e', desc: 'Armes 2,5× plus rapides pendant 6 s.' },
  { id: 'hole', icon: 'a-tornado', name: 'Tornade',    col: '#a979ff', desc: 'Aspire et broie les zombies.' },
];
export const ABIL_CD = { dash: 2.2, over: 35, hole: 28 };

/* ---------- Lieux ---------- */
export const MAPS = [
  { id: 'prairie',   name: 'Prairie',   icon: 'm-prairie', desc: 'Herbe, fleurs et zombies tranquilles.',  mult: 1,   cost: 0,    need: null,
    mod: { hp: 1, spawn: 1, spd: 1, elite: 0.03 },          night: { start: 180, base: 0,    max: 0.72 } },
  { id: 'foret',     name: 'Forêt',     icon: 'm-foret',   desc: 'Arbres géants, rampants en masse.',      mult: 1.3, cost: 400,  need: { map: 'prairie', t: 180 },
    mod: { hp: 1.1, spawn: 1.1, spd: 1, elite: 0.035 },     night: { start: 150, base: 0.12, max: 0.76 } },
  { id: 'ville',     name: 'Ville',     icon: 'm-ville',   desc: 'Rues désertes et voitures abandonnées.', mult: 1.6, cost: 900,  need: { map: 'foret', t: 240 },
    mod: { hp: 1.25, spawn: 1.15, spd: 1.05, elite: 0.04 }, night: { start: 150, base: 0,    max: 0.72 } },
  { id: 'desert',    name: 'Désert',    icon: 'm-desert',  desc: 'Sable brûlant, zombies plus rapides.',   mult: 2,   cost: 1600, need: { map: 'ville', t: 300 },
    mod: { hp: 1.35, spawn: 1.2, spd: 1.12, elite: 0.045 }, night: { start: 240, base: 0,    max: 0.64 } },
  { id: 'cimetiere', name: 'Cimetière', icon: 'm-cimetiere', desc: 'Nuit éternelle, géants partout.',      mult: 2.5, cost: 2500, need: { map: 'desert', t: 300 },
    mod: { hp: 1.55, spawn: 1.3, spd: 1.08, elite: 0.06 },  night: { start: 0, base: 0.5,   max: 0.8 } },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
export function nightAt(map, t) {
  const n = map.night;
  return Math.min(n.max, n.base + Math.max(0, t - n.start) / 120 * (n.max - n.base));
}

/* ---------- Règles des modes ---------- */
export const MODES = {
  solo:   { name: 'Solo',             sharedXp: false, respawn: false, arena: 0,    maxPlayers: 1 },
  coop:   { name: 'Coopération',      sharedXp: true,  respawn: true,  arena: 0,    maxPlayers: 4 },
  versus: { name: 'Dernier Survivant', sharedXp: false, respawn: false, arena: 1500, maxPlayers: 8 },
  // Défense de base : drapeau à protéger, constructions, vagues ; tir à la souris (automatique au tactile)
  base:   { name: 'Défense de base',  sharedXp: true,  respawn: true,  arena: 1700, maxPlayers: 4, base: true, manual: true },
};

/* ---------- Divers ---------- */
export const xpFor = l => Math.floor(3 + 3 * l + Math.pow(l, 1.6));
// PV des zombies : progression douce les 5 premières minutes, puis de plus en plus forte
export function hpMul(t) {
  const base = 1 + t / 60 * 0.3 + (t > 300 ? Math.pow((t - 300) / 60, 1.7) * 0.4 : 0);
  // Nuit sanglante (à partir de 7 min) : +45 % de PV par minute, cumulés — toute partie finit par se terminer
  return t > BLOOD_T ? base * Math.pow(1.45, (t - BLOOD_T) / 60) : base;
}
export const BLOOD_T = 420;
export const MAX_ENEMIES = { local: 380, online: 260 };
export const REVIVE_COST = 150, REVIVE_GEMS = 3;
export const axpFor = l => 100 + 60 * (l - 1);
export const levelReward = l => ({ gems: l % 5 === 0 ? 5 : 2, coins: 50 + 10 * l });
export const PLAYER_COLORS = ['#4aa8ff', '#ff4f5e', '#6fd34a', '#ffcb3d', '#a979ff', '#ff8a3d', '#3dd6c8', '#ff7ab8'];
