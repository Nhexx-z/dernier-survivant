// Amis et clubs : règles du jeu au-dessus du stockage (comptes en ligne uniquement).
// Les noms et descriptions viennent des joueurs : validés ici, échappés à l'affichage côté client.
export const MAX_FRIENDS = 100;
export const CLUB_MAX = 30;
const CLUB_RE = /^[\p{L}\p{N}][\p{L}\p{N} _'-]{1,18}[\p{L}\p{N}]$/u;
const RESERVED = /^(admin|moderat|support|staff|system|serveur|server|claude|anthropic)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = error => ({ ok: false, error });

export function validClubName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!CLUB_RE.test(n)) return fail('Nom du club : 3 à 20 caractères (lettres, chiffres, espace, \' - _).');
  if (RESERVED.test(n)) return fail('Ce nom est réservé.');
  return { ok: true, name: n };
}
export const cleanDesc = d => String(d || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const isId = id => typeof id === 'string' && UUID_RE.test(id);

export class Social {
  constructor({ store, hub }) { this.store = store; this.hub = hub; }
  card(u, presence) {
    const p = presence.get(u.id);
    return { id: u.id, name: u.name, flag: u.flag, mmr: Math.round(u.mmr), on: !!p, where: p ? p.where : 'off', room: p && p.room ? p.room : null };
  }
  notify(uids, what) { for (const id of uids) this.hub.notifyUser(id, { t: 'social', what }); }

  /* ---------- Amis ---------- */
  async friends(me) {
    const links = await this.store.friendLinks(me.id);
    const other = l => (l.lo === me.id ? l.hi : l.lo);
    const users = new Map((await this.store.usersByIds(links.map(other))).map(u => [u.id, u]));
    const pres = this.hub.presence();
    const out = { friends: [], incoming: [], outgoing: [] };
    for (const l of links) {
      const u = users.get(other(l)); if (!u) continue;
      const c = this.card(u, pres);
      if (l.st === 'ok') out.friends.push(c); else if (l.by === me.id) out.outgoing.push(c); else out.incoming.push(c);
    }
    out.friends.sort((a, b) => b.on - a.on || a.name.localeCompare(b.name, 'fr'));
    return { ok: true, ...out };
  }
  async request(me, name) {
    const t = await this.store.userByName(String(name || '').trim().slice(0, 32));
    if (!t) return fail('Aucun joueur avec ce pseudo.');
    if (t.id === me.id) return fail('C\'est ton propre pseudo.');
    const l = await this.store.friendLink(me.id, t.id);
    if (l && l.st === 'ok') return fail('Vous êtes déjà amis.');
    if (l && l.by === me.id) return fail('Demande déjà envoyée.');
    if (l) { // il t'avait déjà demandé : vous devenez amis
      await this.store.setFriendLink(me.id, t.id, 'ok', l.by);
      this.notify([t.id], 'friends');
      return { ok: true, status: 'friends', name: t.name };
    }
    if ((await this.store.friendLinks(me.id)).length >= MAX_FRIENDS) return fail(`Liste pleine (${MAX_FRIENDS} au maximum).`);
    if ((await this.store.friendLinks(t.id)).length >= MAX_FRIENDS) return fail('La liste d\'amis de ce joueur est pleine.');
    await this.store.setFriendLink(me.id, t.id, 'pending', me.id);
    this.notify([t.id], 'friends');
    return { ok: true, status: 'sent', name: t.name };
  }
  async accept(me, id) {
    if (!isId(id)) return fail('Demande introuvable.');
    const l = await this.store.friendLink(me.id, id);
    if (!l || l.st !== 'pending' || l.by === me.id) return fail('Demande introuvable.');
    await this.store.setFriendLink(me.id, id, 'ok', l.by);
    this.notify([id], 'friends');
    return { ok: true };
  }
  async remove(me, id) {
    if (!isId(id)) return fail('Joueur introuvable.');
    if (!(await this.store.friendLink(me.id, id))) return fail('Joueur introuvable.');
    await this.store.deleteFriendLink(me.id, id);
    this.notify([id], 'friends');
    return { ok: true };
  }
  async areFriends(a, b) { const l = await this.store.friendLink(a, b); return !!l && l.st === 'ok'; }

  /* ---------- Clubs ---------- */
  async myClub(me) {
    const m = await this.store.membership(me.id);
    if (!m) return { ok: true, club: null };
    const c = await this.store.clubById(m.club);
    if (!c) return { ok: true, club: null };
    const ms = await this.store.clubMembers(c.id);
    const users = new Map((await this.store.usersByIds(ms.map(x => x.uid))).map(u => [u.id, u]));
    const pres = this.hub.presence();
    const members = ms.filter(x => users.has(x.uid)).map(x => ({ ...this.card(users.get(x.uid), pres), role: x.role, joined: x.joined }))
      .sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || b.on - a.on || b.mmr - a.mmr);
    return { ok: true, club: { id: c.id, name: c.name, desc: c.desc, owner: c.owner, created: c.created, max: CLUB_MAX, members } };
  }
  async search(q) {
    const list = await this.store.searchClubs(String(q || '').trim().slice(0, 20), 20);
    return { ok: true, clubs: list.map(c => ({ id: c.id, name: c.name, desc: c.desc, n: c.n, max: CLUB_MAX })) };
  }
  async create(me, name, desc) {
    const v = validClubName(name);
    if (!v.ok) return v;
    if (await this.store.membership(me.id)) return fail('Quitte d\'abord ton club actuel.');
    const c = await this.store.createClub(v.name, cleanDesc(desc), me.id);
    if (!c) return fail('Ce nom de club est déjà pris.');
    return { ok: true, id: c.id };
  }
  async join(me, id) {
    if (!isId(id)) return fail('Club introuvable.');
    const r = await this.store.addMember(id, me.id, CLUB_MAX);
    if (r === 'missing') return fail('Club introuvable.');
    if (r === 'already') return fail('Quitte d\'abord ton club actuel.');
    if (r === 'full') return fail(`Ce club est complet (${CLUB_MAX} membres).`);
    this.notify((await this.store.clubMembers(id)).map(x => x.uid).filter(u => u !== me.id), 'club');
    return { ok: true };
  }
  async leave(me) {
    const m = await this.store.membership(me.id);
    if (!m) return fail('Tu n\'es dans aucun club.');
    await this.store.removeMember(m.club, me.id);
    const rest = (await this.store.clubMembers(m.club)).sort((a, b) => a.joined - b.joined);
    if (!rest.length) await this.store.deleteClub(m.club);
    else if (m.role === 'owner') await this.store.setClubOwner(m.club, rest[0].uid); // le plus ancien membre prend la tête
    this.notify(rest.map(x => x.uid), 'club');
    return { ok: true };
  }
  async kick(me, id) {
    if (!isId(id) || id === me.id) return fail('Membre introuvable.');
    const m = await this.store.membership(me.id);
    if (!m || m.role !== 'owner') return fail('Seul le chef du club peut exclure un membre.');
    const t = await this.store.membership(id);
    if (!t || t.club !== m.club) return fail('Membre introuvable.');
    await this.store.removeMember(m.club, id);
    this.notify([id, ...(await this.store.clubMembers(m.club)).map(x => x.uid).filter(u => u !== me.id)], 'club');
    return { ok: true };
  }
  async sameClub(a, b) {
    const [x, y] = await Promise.all([this.store.membership(a), this.store.membership(b)]);
    return !!x && !!y && x.club === y.club;
  }
  /** Invitation dans un salon : seulement entre amis ou membres du même club. */
  async canInvite(a, b) { return a !== b && (await this.areFriends(a, b) || await this.sameClub(a, b)); }
}
