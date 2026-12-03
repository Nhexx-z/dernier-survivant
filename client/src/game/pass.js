// Passe de combat (local) : une saison par mois calendaire, 30 paliers gagnés en jouant.
// Les récompenses atteintes et non récupérées sont versées automatiquement au changement de saison.
export const PASS_TIERS = 30;
export const PASS_STEP = 100; // points par palier
export const PASS_MISSION = 30; // points par mission accomplie
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export const seasonId = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
export function seasonName(id) {
  const [y, m] = id.split('-').map(Number);
  return 'Saison ' + MONTHS[m - 1] + ' ' + y;
}
/** Millisecondes avant la fin de la saison en cours (minuit, heure locale, le 1er du mois suivant). */
export function seasonLeft(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() - d.getTime();
}
/** Récompense du palier i (1 à 30) : pièces, et gemmes tous les 3 paliers ; gros lot tous les 10. */
export function tierReward(i) {
  if (i % 10 === 0) return { coins: 250 + 25 * i, gems: 5 + i / 2 };
  if (i % 3 === 0) return { coins: 0, gems: 3 };
  return { coins: 60 + 10 * i, gems: 0 };
}
export const newPass = (d = new Date()) => ({ season: seasonId(d), pts: 0, claimed: [] });
export const passTier = pass => Math.min(PASS_TIERS, Math.floor(pass.pts / PASS_STEP));
export const claimable = pass => { const out = []; for (let i = 1; i <= passTier(pass); i++) if (!pass.claimed.includes(i)) out.push(i); return out; };

export function sanitizePass(raw, d = new Date()) {
  const p = newPass(d);
  if (!raw || typeof raw !== 'object') return p;
  if (typeof raw.season === 'string' && /^\d{4}-\d{2}$/.test(raw.season)) p.season = raw.season;
  p.pts = Math.max(0, Math.min(PASS_TIERS * PASS_STEP, Math.floor(+raw.pts || 0)));
  if (Array.isArray(raw.claimed)) p.claimed = [...new Set(raw.claimed.map(Number).filter(i => Number.isInteger(i) && i >= 1 && i <= PASS_TIERS))];
  return p;
}
/** Change de saison si besoin ; renvoie les récompenses versées automatiquement (ou null). */
export function rollSeason(save, d = new Date()) {
  const id = seasonId(d);
  if (save.pass.season === id) return null;
  const tiers = claimable(save.pass);
  const got = { coins: 0, gems: 0, tiers: tiers.length, season: save.pass.season };
  for (const i of tiers) { const r = tierReward(i); got.coins += r.coins; got.gems += r.gems; }
  save.coins += got.coins; save.gems += got.gems;
  save.pass = newPass(d);
  return tiers.length ? got : null;
}
/** Ajoute des points ; renvoie la liste des paliers nouvellement atteints. */
export function addPassPoints(save, n, d = new Date()) {
  rollSeason(save, d);
  const before = passTier(save.pass);
  save.pass.pts = Math.min(PASS_TIERS * PASS_STEP, save.pass.pts + Math.max(0, Math.floor(n)));
  const out = [];
  for (let i = before + 1; i <= passTier(save.pass); i++) out.push(i);
  return out;
}
export function claimTier(save, i) {
  const p = save.pass;
  if (!Number.isInteger(i) || i < 1 || i > passTier(p) || p.claimed.includes(i)) return null;
  const r = tierReward(i);
  p.claimed.push(i);
  save.coins += r.coins; save.gems += r.gems;
  return r;
}
/** Points gagnés pour une partie : temps de survie, zombies, Mastodontes, vagues tenues (défense). */
export function runPoints({ time = 0, kills = 0, boss = 0, waves = 0 }) {
  return Math.min(120, Math.floor(time / 6) + Math.floor(kills / 20) + boss * 10 + waves * 4);
}
