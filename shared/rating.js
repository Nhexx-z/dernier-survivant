// Classement compétitif : MMR façon Elo, généralisé aux parties à plusieurs (chaque paire de joueurs = un duel).
export const START_MMR = 1000;
export const RANKS = [
  { min: -Infinity, name: 'Bronze',   color: '#b0723f' },
  { min: 1100,      name: 'Argent',   color: '#8d99a6' },
  { min: 1250,      name: 'Or',       color: '#d49b00' },
  { min: 1400,      name: 'Platine',  color: '#2fa89f' },
  { min: 1550,      name: 'Diamant',  color: '#3d7cf0' },
  { min: 1700,      name: 'Champion', color: '#9b3df0' },
];
export function rankOf(mmr) {
  let r = RANKS[0];
  for (const k of RANKS) if (mmr >= k.min) r = k;
  return r;
}
/**
 * @param players [{ id, mmr, place, games }]  place : 1 = vainqueur
 * @returns Map id → variation de MMR
 */
export function rateMatch(players) {
  const n = players.length, out = new Map();
  for (const p of players) out.set(p.id, 0);
  if (n < 2) return out;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = players[i], b = players[j];
    const ea = 1 / (1 + Math.pow(10, (b.mmr - a.mmr) / 400));
    const sa = a.place < b.place ? 1 : a.place > b.place ? 0 : 0.5;
    const ka = (a.games < 10 ? 48 : 28) / (n - 1), kb = (b.games < 10 ? 48 : 28) / (n - 1);
    out.set(a.id, out.get(a.id) + ka * (sa - ea));
    out.set(b.id, out.get(b.id) + kb * ((1 - sa) - (1 - ea)));
  }
  // Le vainqueur gagne toujours un peu, même contre plus faible
  for (const p of players) if (p.place === 1) out.set(p.id, Math.max(out.get(p.id), 4));
  return out;
}
