// Stockage des comptes, sessions et parties classées.
// - PostgreSQL si DATABASE_URL est défini (recommandé en production : données conservées entre redémarrages)
// - sinon un fichier JSON dans DATA_DIR (développement, ou hébergeur avec disque persistant)
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { START_MMR } from '../../shared/rating.js';

const MAX_MATCHES = 5000;

export async function createStore(env = process.env) {
  if (env.DATABASE_URL) {
    const s = new PgStore(env.DATABASE_URL);
    await s.init();
    return s;
  }
  const s = new FileStore(env.DATA_DIR || join(process.cwd(), 'data'));
  await s.init();
  return s;
}

const newUser = (name, salt, hash) => ({
  id: randomUUID(), name, nameLower: name.toLowerCase(), salt, hash, created: Date.now(), flag: 'fr',
  mmr: START_MMR, matches: 0, wins: 0, kills: 0, bestTime: 0, bestPlace: 0,
});
// Amis : un lien par paire de joueurs (lo < hi), « pending » (demande envoyée par `by`) ou « ok »
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const publicUser = u => u && ({ id: u.id, name: u.name, flag: u.flag, mmr: u.mmr, matches: u.matches, wins: u.wins, kills: u.kills, bestTime: u.bestTime, bestPlace: u.bestPlace });

export class FileStore {
  constructor(dir) { this.dir = dir; this.file = join(dir, 'db.json'); this.db = { users: [], sessions: {}, matches: [], friends: [], clubs: [], members: [] }; this.timer = null; this.kind = 'fichier'; }
  async init() {
    await fs.mkdir(this.dir, { recursive: true });
    try { this.db = Object.assign(this.db, JSON.parse(await fs.readFile(this.file, 'utf8'))); } catch (e) { if (e.code !== 'ENOENT') console.error('[store] lecture impossible, base vide :', e.message); }
    this.byId = new Map(this.db.users.map(u => [u.id, u]));
    this.byName = new Map(this.db.users.map(u => [u.nameLower, u]));
  }
  // Écriture atomique et regroupée (évite de corrompre le fichier en cas d'arrêt brutal)
  dirty() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush().catch(e => console.error('[store]', e.message)), 1500);
  }
  async flush() {
    clearTimeout(this.timer); this.timer = null;
    const tmp = this.file + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(this.db));
    await fs.rename(tmp, this.file);
  }
  async userByName(name) { return this.byName.get(String(name).toLowerCase()) || null; }
  async userById(id) { return this.byId.get(id) || null; }
  async createUser(name, salt, hash) {
    if (this.byName.has(name.toLowerCase())) return null;
    const u = newUser(name, salt, hash);
    this.db.users.push(u); this.byId.set(u.id, u); this.byName.set(u.nameLower, u);
    this.dirty();
    return u;
  }
  async updateUser(id, patch) { const u = this.byId.get(id); if (!u) return; Object.assign(u, patch); this.dirty(); }
  async saveSession(tokenHash, uid, exp) { this.db.sessions[tokenHash] = { uid, exp }; this.dirty(); }
  async session(tokenHash) {
    const s = this.db.sessions[tokenHash];
    if (!s) return null;
    if (s.exp < Date.now()) { delete this.db.sessions[tokenHash]; this.dirty(); return null; }
    return s;
  }
  async deleteSession(tokenHash) { delete this.db.sessions[tokenHash]; this.dirty(); }
  async addMatch(m) {
    this.db.matches.push(m);
    if (this.db.matches.length > MAX_MATCHES) this.db.matches.splice(0, this.db.matches.length - MAX_MATCHES);
    this.dirty();
  }
  async history(uid, limit = 15) {
    const out = [];
    for (let i = this.db.matches.length - 1; i >= 0 && out.length < limit; i--) {
      const m = this.db.matches[i], p = m.players.find(x => x.uid === uid);
      if (p) out.push({ at: m.at, map: m.map, players: m.players.length, place: p.place, kills: p.kills, time: p.time, delta: p.delta });
    }
    return out;
  }
  async leaderboard(limit = 50) {
    return this.db.users.filter(u => u.matches > 0).sort((a, b) => b.mmr - a.mmr).slice(0, limit).map(publicUser);
  }
  async stats() { return { users: this.db.users.length, matches: this.db.matches.length }; }
  async usersByIds(ids) { return ids.map(id => this.byId.get(id)).filter(Boolean); }
  /* ---------- Amis ---------- */
  async friendLinks(uid) { return this.db.friends.filter(l => l.lo === uid || l.hi === uid).map(l => ({ ...l })); }
  async friendLink(x, y) { const [lo, hi] = pair(x, y); const l = this.db.friends.find(f => f.lo === lo && f.hi === hi); return l ? { ...l } : null; }
  async setFriendLink(x, y, st, by) {
    const [lo, hi] = pair(x, y);
    const l = this.db.friends.find(f => f.lo === lo && f.hi === hi);
    if (l) Object.assign(l, { st, by, at: Date.now() }); else this.db.friends.push({ lo, hi, st, by, at: Date.now() });
    this.dirty();
  }
  async deleteFriendLink(x, y) {
    const [lo, hi] = pair(x, y), n = this.db.friends.length;
    this.db.friends = this.db.friends.filter(f => !(f.lo === lo && f.hi === hi));
    if (this.db.friends.length !== n) this.dirty();
  }
  /* ---------- Clubs ---------- */
  async createClub(name, desc, owner) {
    const nameLower = name.toLowerCase();
    if (this.db.clubs.some(c => c.nameLower === nameLower) || this.db.members.some(m => m.uid === owner)) return null;
    const c = { id: randomUUID(), name, nameLower, desc, owner, created: Date.now() };
    this.db.clubs.push(c);
    this.db.members.push({ club: c.id, uid: owner, role: 'owner', joined: c.created });
    this.dirty();
    return { ...c };
  }
  async clubById(id) { const c = this.db.clubs.find(x => x.id === id); return c ? { ...c } : null; }
  async searchClubs(q, limit = 20) {
    const t = String(q || '').toLowerCase();
    const count = new Map();
    for (const m of this.db.members) count.set(m.club, (count.get(m.club) || 0) + 1);
    return this.db.clubs.filter(c => !t || c.nameLower.includes(t)).map(c => ({ ...c, n: count.get(c.id) || 0 }))
      .sort((a, b) => b.n - a.n || b.created - a.created).slice(0, limit);
  }
  async clubMembers(id) { return this.db.members.filter(m => m.club === id).map(m => ({ ...m })); }
  async membership(uid) { const m = this.db.members.find(x => x.uid === uid); return m ? { ...m } : null; }
  async addMember(club, uid, max) {
    if (!this.db.clubs.some(c => c.id === club)) return 'missing';
    if (this.db.members.some(m => m.uid === uid)) return 'already';
    if (this.db.members.filter(m => m.club === club).length >= max) return 'full';
    this.db.members.push({ club, uid, role: 'member', joined: Date.now() });
    this.dirty();
    return 'ok';
  }
  async removeMember(club, uid) { this.db.members = this.db.members.filter(m => !(m.club === club && m.uid === uid)); this.dirty(); }
  async setClubOwner(club, uid) {
    const c = this.db.clubs.find(x => x.id === club); if (!c) return;
    c.owner = uid;
    for (const m of this.db.members) if (m.club === club) m.role = m.uid === uid ? 'owner' : 'member';
    this.dirty();
  }
  async deleteClub(id) { this.db.clubs = this.db.clubs.filter(c => c.id !== id); this.db.members = this.db.members.filter(m => m.club !== id); this.dirty(); }
  async close() { await this.flush(); }
}

export class PgStore {
  constructor(url) { this.url = url; this.kind = 'postgresql'; }
  async init() {
    const { default: pg } = await import('pg');
    this.pool = new pg.Pool({ connectionString: this.url, max: 5, ssl: /localhost|127\.0\.0\.1/.test(this.url) ? false : { rejectUnauthorized: false } });
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY, name TEXT NOT NULL, name_lower TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
        created BIGINT NOT NULL, flag TEXT NOT NULL DEFAULT 'fr', mmr REAL NOT NULL DEFAULT ${START_MMR}, matches INT NOT NULL DEFAULT 0,
        wins INT NOT NULL DEFAULT 0, kills INT NOT NULL DEFAULT 0, best_time REAL NOT NULL DEFAULT 0, best_place INT NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, uid UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, exp BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS matches (id UUID PRIMARY KEY, at BIGINT NOT NULL, map TEXT NOT NULL, mode TEXT NOT NULL, players JSONB NOT NULL);
      CREATE TABLE IF NOT EXISTS match_players (match_id UUID REFERENCES matches(id) ON DELETE CASCADE, uid UUID, place INT, kills INT, time REAL, delta REAL, at BIGINT);
      CREATE INDEX IF NOT EXISTS match_players_uid ON match_players(uid, at DESC);
      CREATE INDEX IF NOT EXISTS users_mmr ON users(mmr DESC) WHERE matches > 0;
      CREATE TABLE IF NOT EXISTS friends (lo UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, hi UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        st TEXT NOT NULL, by UUID NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (lo, hi));
      CREATE INDEX IF NOT EXISTS friends_hi ON friends(hi);
      CREATE TABLE IF NOT EXISTS clubs (id UUID PRIMARY KEY, name TEXT NOT NULL, name_lower TEXT UNIQUE NOT NULL, descr TEXT NOT NULL DEFAULT '', owner UUID NOT NULL, created BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS club_members (uid UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, club UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        role TEXT NOT NULL, joined BIGINT NOT NULL);
      CREATE INDEX IF NOT EXISTS club_members_club ON club_members(club);`);
  }
  row(r) { return r && { id: r.id, name: r.name, nameLower: r.name_lower, salt: r.salt, hash: r.hash, created: +r.created, flag: r.flag, mmr: r.mmr, matches: r.matches, wins: r.wins, kills: r.kills, bestTime: r.best_time, bestPlace: r.best_place }; }
  async userByName(name) { const { rows } = await this.pool.query('SELECT * FROM users WHERE name_lower = $1', [String(name).toLowerCase()]); return this.row(rows[0]); }
  async userById(id) { const { rows } = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]); return this.row(rows[0]); }
  async createUser(name, salt, hash) {
    const u = newUser(name, salt, hash);
    try {
      await this.pool.query('INSERT INTO users (id, name, name_lower, salt, hash, created, mmr) VALUES ($1,$2,$3,$4,$5,$6,$7)', [u.id, u.name, u.nameLower, salt, hash, u.created, u.mmr]);
    } catch (e) { if (e.code === '23505') return null; throw e; }
    return u;
  }
  async updateUser(id, p) {
    const map = { flag: 'flag', mmr: 'mmr', matches: 'matches', wins: 'wins', kills: 'kills', bestTime: 'best_time', bestPlace: 'best_place' };
    const keys = Object.keys(p).filter(k => map[k]);
    if (!keys.length) return;
    await this.pool.query(`UPDATE users SET ${keys.map((k, i) => `${map[k]} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...keys.map(k => p[k])]);
  }
  async saveSession(h, uid, exp) { await this.pool.query('INSERT INTO sessions (token_hash, uid, exp) VALUES ($1,$2,$3) ON CONFLICT (token_hash) DO UPDATE SET exp = $3', [h, uid, exp]); }
  async session(h) {
    const { rows } = await this.pool.query('SELECT uid, exp FROM sessions WHERE token_hash = $1', [h]);
    if (!rows[0]) return null;
    if (+rows[0].exp < Date.now()) { await this.deleteSession(h); return null; }
    return { uid: rows[0].uid, exp: +rows[0].exp };
  }
  async deleteSession(h) { await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [h]); }
  async addMatch(m) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('INSERT INTO matches (id, at, map, mode, players) VALUES ($1,$2,$3,$4,$5)', [m.id, m.at, m.map, m.mode, JSON.stringify(m.players)]);
      for (const p of m.players) if (p.uid) await c.query('INSERT INTO match_players (match_id, uid, place, kills, time, delta, at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [m.id, p.uid, p.place, p.kills, p.time, p.delta, m.at]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async history(uid, limit = 15) {
    const { rows } = await this.pool.query(`SELECT mp.place, mp.kills, mp.time, mp.delta, mp.at, m.map, jsonb_array_length(m.players) AS n
      FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.uid = $1 ORDER BY mp.at DESC LIMIT $2`, [uid, limit]);
    return rows.map(r => ({ at: +r.at, map: r.map, players: r.n, place: r.place, kills: r.kills, time: r.time, delta: r.delta }));
  }
  async leaderboard(limit = 50) {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE matches > 0 ORDER BY mmr DESC LIMIT $1', [limit]);
    return rows.map(r => publicUser(this.row(r)));
  }
  async stats() { const { rows } = await this.pool.query('SELECT (SELECT COUNT(*) FROM users) AS u, (SELECT COUNT(*) FROM matches) AS m'); return { users: +rows[0].u, matches: +rows[0].m }; }
  async usersByIds(ids) { if (!ids.length) return []; const { rows } = await this.pool.query('SELECT * FROM users WHERE id = ANY($1::uuid[])', [ids]); return rows.map(r => this.row(r)); }
  /* ---------- Amis ---------- */
  link(r) { return r && { lo: r.lo, hi: r.hi, st: r.st, by: r.by, at: +r.at }; }
  async friendLinks(uid) { const { rows } = await this.pool.query('SELECT * FROM friends WHERE lo = $1 OR hi = $1', [uid]); return rows.map(r => this.link(r)); }
  async friendLink(x, y) { const { rows } = await this.pool.query('SELECT * FROM friends WHERE lo = $1 AND hi = $2', pair(x, y)); return this.link(rows[0]) || null; }
  async setFriendLink(x, y, st, by) {
    await this.pool.query('INSERT INTO friends (lo, hi, st, by, at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (lo, hi) DO UPDATE SET st = $3, by = $4, at = $5', [...pair(x, y), st, by, Date.now()]);
  }
  async deleteFriendLink(x, y) { await this.pool.query('DELETE FROM friends WHERE lo = $1 AND hi = $2', pair(x, y)); }
  /* ---------- Clubs ---------- */
  club(r) { return r && { id: r.id, name: r.name, nameLower: r.name_lower, desc: r.descr, owner: r.owner, created: +r.created, ...(r.n !== undefined ? { n: +r.n } : {}) }; }
  async tx(fn) {
    const c = await this.pool.connect();
    try { await c.query('BEGIN'); const out = await fn(c); await c.query('COMMIT'); return out; } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async createClub(name, desc, owner) {
    const id = randomUUID(), created = Date.now();
    try {
      return await this.tx(async c => {
        await c.query('INSERT INTO clubs (id, name, name_lower, descr, owner, created) VALUES ($1,$2,$3,$4,$5,$6)', [id, name, name.toLowerCase(), desc, owner, created]);
        await c.query('INSERT INTO club_members (uid, club, role, joined) VALUES ($1,$2,$3,$4)', [owner, id, 'owner', created]);
        return { id, name, nameLower: name.toLowerCase(), desc, owner, created };
      });
    } catch (e) { if (e.code === '23505') return null; throw e; }
  }
  async clubById(id) { const { rows } = await this.pool.query('SELECT * FROM clubs WHERE id = $1', [id]); return this.club(rows[0]) || null; }
  async searchClubs(q, limit = 20) {
    const t = String(q || '').toLowerCase().replace(/[%_\\]/g, '');
    const { rows } = await this.pool.query(`SELECT c.*, (SELECT COUNT(*) FROM club_members m WHERE m.club = c.id) AS n FROM clubs c
      WHERE ($1 = '' OR c.name_lower LIKE '%' || $1 || '%') ORDER BY n DESC, c.created DESC LIMIT $2`, [t, limit]);
    return rows.map(r => this.club(r));
  }
  async clubMembers(id) { const { rows } = await this.pool.query('SELECT * FROM club_members WHERE club = $1', [id]); return rows.map(r => ({ club: r.club, uid: r.uid, role: r.role, joined: +r.joined })); }
  async membership(uid) { const { rows } = await this.pool.query('SELECT * FROM club_members WHERE uid = $1', [uid]); const r = rows[0]; return r ? { club: r.club, uid: r.uid, role: r.role, joined: +r.joined } : null; }
  async addMember(club, uid, max) {
    return this.tx(async c => {
      const { rows } = await c.query('SELECT id FROM clubs WHERE id = $1 FOR UPDATE', [club]); // verrou : pas de dépassement du maximum
      if (!rows[0]) return 'missing';
      if ((await c.query('SELECT 1 FROM club_members WHERE uid = $1', [uid])).rows[0]) return 'already';
      const n = +(await c.query('SELECT COUNT(*) AS n FROM club_members WHERE club = $1', [club])).rows[0].n;
      if (n >= max) return 'full';
      await c.query('INSERT INTO club_members (uid, club, role, joined) VALUES ($1,$2,$3,$4)', [uid, club, 'member', Date.now()]);
      return 'ok';
    }).catch(e => { if (e.code === '23505') return 'already'; throw e; });
  }
  async removeMember(club, uid) { await this.pool.query('DELETE FROM club_members WHERE club = $1 AND uid = $2', [club, uid]); }
  async setClubOwner(club, uid) {
    await this.tx(async c => {
      await c.query('UPDATE clubs SET owner = $2 WHERE id = $1', [club, uid]);
      await c.query("UPDATE club_members SET role = CASE WHEN uid = $2 THEN 'owner' ELSE 'member' END WHERE club = $1", [club, uid]);
    });
  }
  async deleteClub(id) { await this.pool.query('DELETE FROM clubs WHERE id = $1', [id]); }
  async close() { await this.pool.end(); }
}
export { publicUser };
