// Sauvegarde locale (solo) avec migration automatique des anciennes versions du jeu.
import { SHIPS, MAPS, PERMS, axpFor, levelReward } from '../../../shared/data.js';
import { newPass, sanitizePass } from './pass.js';

const KEY = 'dernier-survivant-save-v2';
const OLD_KEY = 'neon-nova-save-v1';
export const DEFAULT_KEYS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  dash: ['Space', 'ShiftLeft'], nova: ['KeyE'], over: ['KeyR'], hole: ['KeyF'], pause: ['Escape', 'KeyP'],
};
const defSettings = () => ({
  master: 0.8, sfx: 0.9, music: 0.5, muted: false, vib: true, dmgNums: true, shake: true, quality: 'auto',
  aim: 'auto', uiScale: 1, fps: false, theme: 'auto', keys: JSON.parse(JSON.stringify(DEFAULT_KEYS)), tutorial: true,
});
const defSave = () => ({
  v: 2, coins: 0, gems: 0, best: 0, bestKills: 0, bestLvl: 0, bestCombo: 0, runs: 0, perm: {},
  ship: 'nova', ships: ['nova'], missions: [], mTier: {}, lastDay: '', streak: 0,
  map: 'prairie', maps: ['prairie'], mapBest: {}, axp: 0, alvl: 1, name: 'Survivant', flag: 'fr',
  settings: defSettings(), tutorialDone: false, baseHelp: false, bestWave: 0,
  mode: 'solo', stats: defStats(), pass: newPass(), newsSeen: '',
});
export const MODES_HOME = ['solo', 'base', 'multi'];
export const BASE_MAPS = ['prairie', 'foret', 'cimetiere']; // cartes jouables en Défense de base
// Statistiques cumulées de toutes les parties (records à part : best, bestKills…)
const STAT_KEYS = ['kills', 'time', 'boss', 'elites', 'coins', 'missions', 'base', 'online'];
const defStats = () => Object.fromEntries(STAT_KEYS.map(k => [k, 0]));
const FLAG_FROM_EMOJI = { '🇫🇷': 'fr', '🇧🇪': 'be', '🇨🇭': 'ch', '🇨🇦': 'ca', '🇱🇺': 'lu', '🇲🇦': 'ma', '🇩🇿': 'dz', '🇹🇳': 'tn', '🇸🇳': 'sn', '🇨🇮': 'ci', '🇨🇲': 'cm', '🇭🇹': 'ht', '🇺🇸': 'us', '🇬🇧': 'gb', '🇪🇸': 'es', '🇮🇹': 'it', '🇩🇪': 'de', '🇵🇹': 'pt', '🇧🇷': 'br', '🇯🇵': 'jp' };
const int = (v, min = 0) => Math.max(min, Math.floor(+v || 0));

export function sanitizeName(s) {
  return String(s || '').replace(/[^\p{L}\p{N} _\-.]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}
export function loadSave() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY)) || JSON.parse(localStorage.getItem(OLD_KEY)); } catch (e) { raw = null; }
  const s = defSave();
  if (!raw || typeof raw !== 'object') return s;
  for (const k of ['coins', 'gems', 'best', 'bestKills', 'bestLvl', 'bestCombo', 'runs', 'axp', 'streak']) s[k] = int(raw[k]);
  s.alvl = int(raw.alvl, 1);
  s.lastDay = typeof raw.lastDay === 'string' ? raw.lastDay.slice(0, 12) : '';
  for (const p of PERMS) { const v = int(raw.perm && raw.perm[p.id]); if (v) s.perm[p.id] = Math.min(p.max, v); }
  s.ships = Array.isArray(raw.ships) ? raw.ships.filter(x => SHIPS.some(sh => sh.id === x)) : ['nova'];
  if (!s.ships.includes('nova')) s.ships.unshift('nova');
  s.ship = s.ships.includes(raw.ship) ? raw.ship : 'nova';
  s.maps = Array.isArray(raw.maps) ? raw.maps.filter(x => MAPS.some(m => m.id === x)) : ['prairie'];
  if (!s.maps.includes('prairie')) s.maps.unshift('prairie');
  s.map = MAPS.some(m => m.id === raw.map) ? raw.map : 'prairie';
  if (raw.mapBest && typeof raw.mapBest === 'object') for (const m of MAPS) if (raw.mapBest[m.id]) s.mapBest[m.id] = +raw.mapBest[m.id] || 0;
  if (!s.mapBest.prairie && s.best) s.mapBest.prairie = s.best;
  if (raw.mTier && typeof raw.mTier === 'object') for (const k in raw.mTier) s.mTier[k] = int(raw.mTier[k]);
  s.missions = Array.isArray(raw.missions) ? raw.missions.filter(m => m && typeof m.k === 'string' && Number.isInteger(m.tier)).slice(0, 3).map(m => ({ k: m.k, tier: m.tier, lock: !!m.lock })) : [];
  s.name = sanitizeName(raw.name) || 'Survivant';
  s.flag = typeof raw.flag === 'string' ? (FLAG_FROM_EMOJI[raw.flag] || (/^[a-z]{2}$/.test(raw.flag) ? raw.flag : 'fr')) : 'fr';
  s.tutorialDone = !!raw.tutorialDone || s.runs > 0;
  s.baseHelp = !!raw.baseHelp;
  s.bestWave = int(raw.bestWave);
  s.mode = MODES_HOME.includes(raw.mode) ? raw.mode : 'solo';
  if (raw.stats && typeof raw.stats === 'object') for (const k of STAT_KEYS) s.stats[k] = k === 'time' ? Math.max(0, +raw.stats[k] || 0) : int(raw.stats[k]);
  s.pass = sanitizePass(raw.pass);
  s.newsSeen = typeof raw.newsSeen === 'string' ? raw.newsSeen.slice(0, 32) : '';
  const st = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const d = s.settings;
  for (const k of ['master', 'sfx', 'music']) if (st[k] !== undefined) d[k] = Math.min(1, Math.max(0, +st[k] || 0));
  if (st.vol !== undefined) d.master = Math.min(1, Math.max(0, +st.vol || 0)); // ancienne version
  d.muted = !!(st.muted ?? raw.muted);
  for (const k of ['vib', 'dmgNums', 'shake', 'fps']) if (typeof st[k] === 'boolean') d[k] = st[k];
  if (['auto', 'low', 'medium', 'high', 'ultra'].includes(st.quality)) d.quality = st.quality;
  if (['auto', 'mouse'].includes(st.aim)) d.aim = st.aim;
  if (['auto', 'light', 'dark'].includes(st.theme)) d.theme = st.theme;
  if (+st.uiScale >= 0.75 && +st.uiScale <= 1.5) d.uiScale = +st.uiScale;
  if (st.keys && typeof st.keys === 'object') for (const k in DEFAULT_KEYS) if (Array.isArray(st.keys[k])) d.keys[k] = st.keys[k].filter(c => typeof c === 'string' && c.length < 24).slice(0, 2);
  return s;
}
export function persist(save) { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* stockage plein ou désactivé */ } }
export function resetSave() { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch (e) { /* rien */ } }
export function grantAccountXp(save, n) {
  save.axp += n;
  const ups = [];
  while (save.axp >= axpFor(save.alvl)) {
    save.axp -= axpFor(save.alvl); save.alvl++;
    const rw = levelReward(save.alvl);
    save.gems += rw.gems; save.coins += rw.coins;
    ups.push(rw);
  }
  return ups;
}
