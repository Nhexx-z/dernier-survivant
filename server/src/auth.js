// Comptes : mots de passe hachés avec scrypt + sel unique ; jetons de session aléatoires (seul leur hachage est stocké).
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { publicUser } from './store.js';

const SESSION_MS = 30 * 24 * 3600 * 1000;
const scryptP = (pass, salt) => new Promise((res, rej) => scrypt(pass, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
export const hashToken = t => createHash('sha256').update(String(t)).digest('hex');
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _-]{1,14}[\p{L}\p{N}]$/u;
const RESERVED = /^(admin|moderat|support|staff|system|serveur|server|claude|anthropic)/i;

export function validName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(n)) return { ok: false, error: 'Pseudo invalide : 3 à 16 caractères (lettres, chiffres, espace, - et _).' };
  if (RESERVED.test(n)) return { ok: false, error: 'Ce pseudo est réservé.' };
  return { ok: true, name: n };
}
export class Auth {
  constructor(store) { this.store = store; }
  async register(name, pass) {
    const v = validName(name);
    if (!v.ok) return v;
    if (typeof pass !== 'string' || pass.length < 8 || pass.length > 72) return { ok: false, error: 'Mot de passe : 8 à 72 caractères.' };
    const salt = randomBytes(16).toString('hex');
    const hash = (await scryptP(pass, salt)).toString('hex');
    const u = await this.store.createUser(v.name, salt, hash);
    if (!u) return { ok: false, error: 'Ce pseudo est déjà pris.' };
    return { ok: true, token: await this.issue(u.id), user: publicUser(u) };
  }
  async login(name, pass) {
    const u = await this.store.userByName(String(name || '').trim());
    // Même temps de calcul que le compte existe ou non (pas d'indice sur les pseudos existants)
    const salt = u ? u.salt : 'x'.repeat(32);
    const k = await scryptP(String(pass || ''), salt);
    if (!u || !timingSafeEqual(k, Buffer.from(u.hash, 'hex'))) return { ok: false, error: 'Pseudo ou mot de passe incorrect.' };
    return { ok: true, token: await this.issue(u.id), user: publicUser(u) };
  }
  async issue(uid) {
    const token = randomBytes(32).toString('base64url');
    await this.store.saveSession(hashToken(token), uid, Date.now() + SESSION_MS);
    return token;
  }
  async userFromToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const s = await this.store.session(hashToken(token));
    return s ? this.store.userById(s.uid) : null;
  }
  async logout(token) { if (typeof token === 'string') await this.store.deleteSession(hashToken(token)); }
}
