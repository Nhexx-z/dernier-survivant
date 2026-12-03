// Progression solo : missions, bonus quotidien.
import { addPassPoints, PASS_MISSION } from './pass.js';
export const fmtTime = s => { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' M' : n >= 1e4 ? Math.round(n / 1e3) + ' k' : String(Math.round(n));

export const MISSION_T = {
  kills:    { txt: n => `Élimine ${n} zombies en une partie`, vals: [150, 400, 800, 1500, 3000] },
  time:     { txt: n => `Survis ${fmtTime(n)}`, vals: [120, 240, 360, 540, 720] },
  boss:     { txt: n => `Abats ${n} Mastodonte${n > 1 ? 's' : ''} en une partie`, vals: [1, 2, 3, 4] },
  combo:    { txt: n => `Fais un combo de ${n}`, vals: [50, 100, 200, 400, 800] },
  lvl:      { txt: n => `Atteins le niveau ${n}`, vals: [8, 12, 18, 25, 32] },
  novas:    { txt: n => `Lance ${n} Méga-Bombe${n > 1 ? 's' : ''} en une partie`, vals: [1, 3, 5, 8] },
  elites:   { txt: n => `Élimine ${n} zombies radioactifs en une partie`, vals: [2, 5, 10, 20] },
  coinsrun: { txt: n => `Ramasse ${n} pièces en une partie`, vals: [15, 40, 80, 150] },
};
const MREW = [40, 80, 140, 220, 320, 450];
export const mTarget = (k, tier) => { const v = MISSION_T[k].vals; return tier < v.length ? v[tier] : v[v.length - 1] * (tier - v.length + 2); };
export const mReward = tier => MREW[Math.min(tier, MREW.length - 1)] + Math.max(0, tier - MREW.length + 1) * 150;

export function ensureMissions(save) {
  save.missions = save.missions.filter(m => MISSION_T[m.k]);
  while (save.missions.length < 3) save.missions.push(newMission(save, save.missions.map(m => m.k)));
}
function newMission(save, exclude) {
  const ks = Object.keys(MISSION_T).filter(k => !exclude.includes(k));
  const k = ks[Math.floor(Math.random() * ks.length)];
  return { k, tier: save.mTier[k] || 0 };
}
export function mValue(k, w, p) {
  if (!w || !p) return 0;
  switch (k) {
    case 'kills': return p.kills;
    case 'time': return w.t;
    case 'boss': return p.bossKills;
    case 'combo': return p.bestCombo;
    case 'lvl': return p.lvl;
    case 'novas': return p.novaCount;
    case 'elites': return p.eliteKills;
    case 'coinsrun': return p.runCoins;
  }
  return 0;
}
/** Vérifie les missions ; renvoie la liste des missions accomplies (pour les notifications). */
export function checkMissions(save, w, p) {
  const done = [];
  for (let i = 0; i < save.missions.length; i++) {
    const m = save.missions[i], target = mTarget(m.k, m.tier);
    if (m.lock) continue;
    if (mValue(m.k, w, p) >= target) {
      const rw = mReward(m.tier);
      save.coins += rw; save.gems += 1;
      save.mTier[m.k] = m.tier + 1;
      save.stats.missions++;
      done.push({ text: MISSION_T[m.k].txt(target), coins: rw, tiers: addPassPoints(save, PASS_MISSION) });
      const nm = newMission(save, save.missions.map(x => x.k));
      nm.lock = true; // compte à partir de la prochaine partie
      save.missions[i] = nm;
    }
  }
  return done;
}
const dayStr = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
export function checkDaily(save) {
  const now = new Date(), today = dayStr(now), y = new Date(now.getTime());
  y.setDate(y.getDate() - 1);
  if (save.lastDay === today) return null;
  save.streak = save.lastDay === dayStr(y) ? (save.streak || 0) + 1 : 1;
  save.lastDay = today;
  const coins = Math.min(200, 30 + 20 * (save.streak - 1)), gems = save.streak % 7 === 0 ? 5 : 1;
  save.coins += coins; save.gems += gems;
  return { coins, gems, streak: save.streak };
}
