// Amis et clubs : vraies requêtes HTTP et vrais clients WebSocket sur un serveur lancé pour le test.
// Avec TEST_DATABASE_URL, les mêmes scénarios tournent aussi sur PostgreSQL.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../server/src/index.js';
import { FileStore, PgStore } from '../../server/src/store.js';
import { validClubName, cleanDesc, CLUB_MAX } from '../../server/src/social.js';
import { PROTOCOL_VERSION } from '../../shared/protocol.js';

test('validation des noms et descriptions de club', () => {
  assert.equal(validClubName('Les Rôdeurs').ok, true);
  assert.equal(validClubName('ab').ok, false);
  assert.equal(validClubName('<script>').ok, false);
  assert.equal(validClubName('Admins du jeu').ok, false);
  assert.equal(cleanDesc('  salut\u0000\u202e  à   tous  '), 'salut à tous');
  assert.equal(cleanDesc('x'.repeat(200)).length, 80);
});

const stores = [['fichier', async () => { const dir = mkdtempSync(join(tmpdir(), 'ds-social-')); const s = new FileStore(dir); await s.init(); return { s, done: () => rmSync(dir, { recursive: true, force: true }) }; }]];
if (process.env.TEST_DATABASE_URL) stores.push(['postgresql', async () => { const s = new PgStore(process.env.TEST_DATABASE_URL); await s.init(); await s.pool.query('TRUNCATE users, sessions, matches, match_players, friends, clubs, club_members CASCADE'); return { s, done: () => {} }; }]);

for (const [kind, make] of stores) describe('amis et clubs · stockage ' + kind, () => {
  let srv, base, done;
  before(async () => { const m = await make(); done = m.done; srv = await start({ port: 0, host: '127.0.0.1', store: m.s, quiet: true }); base = 'http://127.0.0.1:' + srv.port; });
  after(async () => { await srv.stop(); done(); });

  let ipn = 0; // une adresse par appel : la limite anti-abus (12 inscriptions par minute et par adresse) ne gêne pas le test
  const call = async (method, path, token, body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.' + (kind.length) + '.' + (++ipn % 250), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const get = (p, t) => call('GET', p, t), post = (p, t, b = {}) => call('POST', p, t, b);
  const account = async name => { const r = await post('/api/register', null, { name, pass: 'motdepasse-' + name }); assert.equal(r.status, 200, JSON.stringify(r.body)); return { token: r.body.token, id: r.body.user.id, name }; };
  function ws(token) {
    return new Promise((resolve, reject) => {
      const w = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
      const c = { w, msgs: [], waiters: [] };
      w.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(d.toString()); c.msgs.push(m); for (const x of c.waiters.slice()) if (x.p(m)) { c.waiters.splice(c.waiters.indexOf(x), 1); x.r(m); } });
      w.on('error', reject);
      c.send = o => w.send(JSON.stringify(o));
      c.wait = (t, ms = 6000) => new Promise((res, rej) => { const f = c.msgs.findIndex(m => m.t === t); if (f >= 0) return res(c.msgs.splice(f, 1)[0]); c.waiters.push({ p: m => m.t === t, r: m => { c.msgs.splice(c.msgs.indexOf(m), 1); res(m); } }); setTimeout(() => rej(new Error('attente ' + t)), ms); });
      w.on('open', async () => { c.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'x', flag: 'fr', ship: 'nova', token }); await c.wait('welcome'); resolve(c); });
    });
  }

  test('il faut un compte', async () => {
    assert.equal((await get('/api/friends')).status, 401);
    assert.equal((await post('/api/club/create', null, { name: 'Club' })).status, 401);
  });

  test('demande d\'ami, acceptation, présence et retrait', async () => {
    const A = await account('Alice' + kind.slice(0, 3)), B = await account('Bruno' + kind.slice(0, 3));
    const wb = await ws(B.token);
    assert.equal((await post('/api/friends/add', A.token, { name: 'inconnu-xyz' })).body.error, 'Aucun joueur avec ce pseudo.');
    assert.equal((await post('/api/friends/add', A.token, { name: A.name })).status, 400);
    const r = await post('/api/friends/add', A.token, { name: B.name.toLowerCase() });
    assert.equal(r.body.status, 'sent');
    assert.equal((await wb.wait('social')).what, 'friends'); // Bruno est prévenu en direct
    assert.equal((await post('/api/friends/add', A.token, { name: B.name })).body.error, 'Demande déjà envoyée.');
    let fa = (await get('/api/friends', A.token)).body, fb = (await get('/api/friends', B.token)).body;
    assert.deepEqual([fa.outgoing.length, fa.incoming.length, fb.incoming.length, fb.friends.length], [1, 0, 1, 0]);
    assert.equal(fb.incoming[0].name, A.name);
    assert.equal((await post('/api/friends/accept', A.token, { id: B.id })).status, 400); // on n'accepte pas sa propre demande
    assert.equal((await post('/api/friends/accept', B.token, { id: A.id })).status, 200);
    fa = (await get('/api/friends', A.token)).body;
    assert.equal(fa.friends.length, 1);
    assert.equal(fa.friends[0].on, true); // Bruno est connecté au WebSocket
    assert.equal(fa.friends[0].where, 'menu');
    // Bruno crée un salon : Alice le voit et peut le rejoindre
    wb.send({ t: 'create', mode: 'coop', map: 'prairie', public: false });
    await wb.wait('room');
    fa = (await get('/api/friends', A.token)).body;
    assert.equal(fa.friends[0].where, 'lobby');
    assert.match(fa.friends[0].room, /^[A-Z0-9]{5}$/);
    // Bruno invite Alice (connectée) : elle reçoit le code du salon
    const wa = await ws(A.token);
    wb.send({ t: 'invite', to: A.id });
    const inv = await wa.wait('invited');
    assert.equal(inv.from, B.name);
    assert.equal(inv.code, fa.friends[0].room);
    await post('/api/friends/remove', A.token, { id: B.id });
    assert.equal((await get('/api/friends', B.token)).body.friends.length, 0);
    // plus amis : invitation refusée
    await new Promise(r => setTimeout(r, 5100));
    wb.send({ t: 'invite', to: A.id });
    assert.match((await wb.wait('err')).m, /amis/);
    wa.w.close(); wb.w.close();
  });

  test('demandes croisées : amis directement', async () => {
    const A = await account('Cara' + kind.slice(0, 3)), B = await account('Dani' + kind.slice(0, 3));
    await post('/api/friends/add', A.token, { name: B.name });
    assert.equal((await post('/api/friends/add', B.token, { name: A.name })).body.status, 'friends');
    assert.equal((await get('/api/friends', A.token)).body.friends.length, 1);
  });

  test('club : création, recherche, adhésion, exclusion, départ du chef', async () => {
    const O = await account('Owen' + kind.slice(0, 3)), M = await account('Mila' + kind.slice(0, 3)), X = await account('Xavi' + kind.slice(0, 3));
    assert.equal((await post('/api/club/create', O.token, { name: 'x' })).status, 400);
    const c = await post('/api/club/create', O.token, { name: 'Les Rôdeurs ' + kind.slice(0, 3), desc: 'On survit ensemble' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal((await post('/api/club/create', M.token, { name: 'les rôdeurs ' + kind.slice(0, 3) })).body.error, 'Ce nom de club est déjà pris.');
    assert.equal((await post('/api/club/create', O.token, { name: 'Autre club' })).body.error, 'Quitte d\'abord ton club actuel.');
    const found = (await get('/api/clubs?q=' + encodeURIComponent('rôdeurs'), M.token)).body.clubs;
    assert.equal(found.length, 1);
    assert.equal(found[0].n, 1);
    const wo = await ws(O.token);
    assert.equal((await post('/api/club/join', M.token, { id: found[0].id })).status, 200);
    assert.equal((await wo.wait('social')).what, 'club');
    assert.equal((await post('/api/club/join', X.token, { id: found[0].id })).status, 200);
    assert.equal((await post('/api/club/join', X.token, { id: found[0].id })).body.error, 'Quitte d\'abord ton club actuel.');
    let club = (await get('/api/club', M.token)).body.club;
    assert.equal(club.members.length, 3);
    assert.equal(club.members[0].role, 'owner');
    assert.equal(club.members[0].name, O.name);
    assert.equal(club.desc, 'On survit ensemble');
    assert.equal((await post('/api/club/kick', M.token, { id: X.id })).body.error, 'Seul le chef du club peut exclure un membre.');
    assert.equal((await post('/api/club/kick', O.token, { id: X.id })).status, 200);
    assert.equal((await get('/api/club', X.token)).body.club, null);
    // invitation possible entre membres du même club (sans être amis)
    const wm = await ws(M.token);
    wo.send({ t: 'create', mode: 'coop', map: 'prairie', public: false });
    await wo.wait('room');
    wo.send({ t: 'invite', to: M.id });
    assert.equal((await wm.wait('invited')).from, O.name);
    // le chef part : le plus ancien membre restant devient chef
    assert.equal((await post('/api/club/leave', O.token)).status, 200);
    club = (await get('/api/club', M.token)).body.club;
    assert.equal(club.members.length, 1);
    assert.equal(club.owner, M.id);
    assert.equal(club.members[0].role, 'owner');
    // le dernier membre part : le club disparaît
    assert.equal((await post('/api/club/leave', M.token)).status, 200);
    assert.equal((await get('/api/clubs?q=' + encodeURIComponent('rôdeurs'), M.token)).body.clubs.length, 0);
    assert.equal((await post('/api/club/leave', M.token)).body.error, 'Tu n\'es dans aucun club.');
    wo.w.close(); wm.w.close();
  });

  test('club complet', async () => {
    const O = await account('Chef' + kind.slice(0, 3));
    const id = (await post('/api/club/create', O.token, { name: 'Complet ' + kind.slice(0, 3) })).body.id;
    for (let i = 1; i < CLUB_MAX; i++) assert.equal(await srv.store.addMember(id, (await srv.store.createUser('Membre' + i + kind.slice(0, 3), 'x', 'y')).id, CLUB_MAX), 'ok');
    const late = await account('Retard' + kind.slice(0, 3));
    assert.match((await post('/api/club/join', late.token, { id })).body.error, /complet/);
  });
});
