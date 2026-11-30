// Tests d'intégration du serveur : vrais clients WebSocket connectés au serveur lancé dans le test.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../../server/src/index.js';
import { FileStore } from '../../server/src/store.js';
import { decodeSnapshot, PROTOCOL_VERSION } from '../../shared/protocol.js';

let srv, dir, base;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ds-test-'));
  const store = new FileStore(dir); await store.init();
  srv = await start({ port: 0, host: '127.0.0.1', store, quiet: true });
  base = 'http://127.0.0.1:' + srv.port;
});
after(async () => { await srv.stop(); rmSync(dir, { recursive: true, force: true }); });

// Petit client de test : file de messages JSON + instantanés binaires
function client(hello = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
    const c = { ws, msgs: [], snaps: [], waiters: [] };
    ws.on('message', (d, bin) => {
      if (bin) { c.snaps.push(decodeSnapshot(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))); return; }
      const m = JSON.parse(d.toString()); c.msgs.push(m);
      for (const w of c.waiters.slice()) if (w.pred(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); }
    });
    ws.on('error', reject);
    c.send = o => ws.send(JSON.stringify(o));
    c.wait = (t, pred = () => true, ms = 8000) => new Promise((res, rej) => {
      const found = c.msgs.find(m => m.t === t && pred(m));
      if (found) { c.msgs.splice(c.msgs.indexOf(found), 1); return res(found); }
      const w = { pred: m => m.t === t && pred(m), res: m => { c.msgs.splice(c.msgs.indexOf(m), 1); res(m); } };
      c.waiters.push(w);
      setTimeout(() => rej(new Error('attente ' + t + ' expirée')), ms);
    });
    ws.on('open', async () => { c.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'Testeur', flag: 'fr', ship: 'nova', ...hello }); c.welcome = await c.wait('welcome'); resolve(c); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function post(path, body, token) {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

test('connexion et version du protocole', async () => {
  const c = await client();
  assert.ok(c.welcome.id > 0);
  c.ws.close();
  const bad = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: base });
  await new Promise(r => bad.on('open', r));
  bad.send(JSON.stringify({ t: 'hello', v: 999 }));
  const code = await new Promise(r => bad.on('close', c2 => r(c2)));
  assert.equal(code, 4000);
});

test('origine refusée', async () => {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: 'https://site-pirate.example' });
  const err = await new Promise(r => { ws.on('unexpected-response', (q, res) => { r(res.statusCode); res.destroy(); q.destroy(); }); ws.on('error', () => r('err')); });
  assert.ok(err === 403 || err === 'err');
});

test('salon coop : créer, rejoindre, jouer, synchroniser, reconnecter', async () => {
  const a = await client({ name: 'Alice' }), b = await client({ name: 'Bob' });
  a.send({ t: 'create', mode: 'coop', map: 'prairie', public: true });
  const ra = await a.wait('room');
  assert.equal(ra.room.players.length, 1);
  const code = ra.room.code;
  // Le salon apparaît dans la liste publique
  b.send({ t: 'list' });
  const list = await b.wait('rooms');
  assert.ok(list.list.some(r => r.code === code));
  b.send({ t: 'join', code });
  const rb = await b.wait('room', m => m.room.players.length === 2);
  assert.equal(rb.room.players.find(p => p.host).name, 'Alice');
  // Lancement refusé tant que Bob n'est pas prêt
  a.send({ t: 'start' });
  await a.wait('err');
  b.send({ t: 'ready', r: true });
  await a.wait('room', m => m.room.players.every(p => p.ready || p.host));
  a.send({ t: 'start' });
  const sa = await a.wait('start', () => true, 9000), sb = await b.wait('start', () => true, 9000);
  assert.equal(sa.roster.length, 2);
  // Instantanés reçus ; les déplacements de Bob sont pris en compte par le serveur
  await sleep(400);
  const pid = sb.you;
  const x0 = b.snaps.at(-1).players.find(p => p.id === pid).x;
  for (let i = 1; i <= 20; i++) { b.send({ t: 'in', s: i, mx: 1, my: 0, ax: 0, ay: 0, aim: false }); await sleep(33); }
  await sleep(300);
  const last = b.snaps.at(-1);
  const x1 = last.players.find(p => p.id === pid).x;
  assert.ok(x1 - x0 > 60, 'Bob a avancé : ' + (x1 - x0));
  assert.ok(last.ack >= 15, 'accusé de réception des entrées');
  assert.ok(a.snaps.at(-1).players.find(p => p.id === pid).x > x0 + 50, 'Alice voit Bob bouger');
  // Entrées invalides ignorées sans planter
  b.send({ t: 'in', s: 999, mx: 'NaN', my: 1e99, ax: null });
  b.send({ t: 'ab', a: 'pirate' });
  b.send('{"t": malformé');
  await sleep(200);
  // Reconnexion : Bob coupe et revient avec son jeton de reprise
  const resume = sb.resume;
  b.ws.terminate();
  await a.wait('toast', m => /connexion/.test(m.m));
  const b2 = await client({ name: 'Bob', resume });
  const s2 = await b2.wait('start');
  assert.equal(s2.you, pid, 'même joueur après reconnexion');
  await sleep(300);
  assert.ok(b2.snaps.length > 0, 'instantanés après reconnexion');
  // Arrivée en cours de partie
  const c = await client({ name: 'Chloé' });
  c.send({ t: 'join', code });
  const sc = await c.wait('start');
  assert.equal(sc.roster.length, 3);
  a.ws.close(); b2.ws.close(); c.ws.close();
});

test('comptes : inscription, connexion, validation, jeton', async () => {
  let r = await post('/api/register', { name: 'ab', pass: '12345678' });
  assert.equal(r.status, 400);
  r = await post('/api/register', { name: 'Joueur Un', pass: 'court' });
  assert.equal(r.status, 400);
  r = await post('/api/register', { name: '<script>', pass: 'motdepasse1' });
  assert.equal(r.status, 400);
  r = await post('/api/register', { name: 'Joueur Un', pass: 'motdepasse1' });
  assert.equal(r.status, 200);
  assert.ok(r.body.token.length > 30);
  r = await post('/api/register', { name: 'joueur un', pass: 'motdepasse2' });
  assert.equal(r.status, 400, 'pseudo déjà pris (insensible à la casse)');
  r = await post('/api/login', { name: 'Joueur Un', pass: 'mauvais!!' });
  assert.equal(r.status, 400);
  r = await post('/api/login', { name: 'Joueur Un', pass: 'motdepasse1' });
  assert.equal(r.status, 200);
  const me = await fetch(base + '/api/me', { headers: { Authorization: 'Bearer ' + r.body.token } }).then(x => x.json());
  assert.equal(me.user.name, 'Joueur Un');
  const anon = await fetch(base + '/api/me');
  assert.equal(anon.status, 401);
});

test('classé : matchmaking, partie, MMR, historique, classement', async () => {
  const u1 = (await post('/api/register', { name: 'Rival A', pass: 'motdepasse1' })).body;
  const u2 = (await post('/api/register', { name: 'Rival B', pass: 'motdepasse2' })).body;
  const guest = await client({ name: 'Invité' });
  guest.send({ t: 'queue', mode: 'versus' });
  const e = await guest.wait('err');
  assert.match(e.m, /compte/);
  const a = await client({ token: u1.token }), b = await client({ token: u2.token });
  assert.equal(a.welcome.account.name, 'Rival A');
  a.send({ t: 'queue', mode: 'versus' }); b.send({ t: 'queue', mode: 'versus' });
  await a.wait('queue');
  const ra = await a.wait('room', m => m.room.ranked && m.room.players.length === 2, 20000);
  assert.equal(ra.room.players.length, 2);
  const sa = await a.wait('start', () => true, 12000);
  await b.wait('start', () => true, 4000);
  // On termine la partie : B est éliminé, A gagne
  const room = [...srv.hub.rooms.values()].find(r => r.ranked);
  const w = room.world, pb = w.players.find(p => p.id !== sa.you);
  pb.inv = 0; pb.ghost = 0; w.hitPlayer(pb, 1e9);
  const end = await a.wait('end', () => true, 6000);
  const meA = end.results.players.find(p => p.id === sa.you);
  assert.equal(meA.place, 1);
  assert.ok(meA.delta > 0, 'le vainqueur gagne du MMR');
  assert.ok(!('uid' in meA), 'les identifiants de compte ne sont pas divulgués');
  await sleep(200);
  const hist = await fetch(base + '/api/history', { headers: { Authorization: 'Bearer ' + u1.token } }).then(x => x.json());
  assert.equal(hist.matches[0].place, 1);
  const lb = await fetch(base + '/api/leaderboard').then(x => x.json());
  assert.equal(lb.players[0].name, 'Rival A');
  assert.ok(lb.players[0].mmr > lb.players[1].mmr);
  a.ws.close(); b.ws.close(); guest.ws.close();
});

test('coop rapide : deux joueurs regroupés', async () => {
  const a = await client({ name: 'Rapide A' }), b = await client({ name: 'Rapide B' });
  a.send({ t: 'queue', mode: 'coop' }); b.send({ t: 'queue', mode: 'coop' });
  const s = await a.wait('start', () => true, 20000);
  assert.equal(s.mode, 'coop');
  assert.equal(s.roster.length, 2);
  a.ws.close(); b.ws.close();
});

test('limitation de débit et taille des messages', async () => {
  const c = await client();
  const big = 'x'.repeat(10000);
  const closed = new Promise(r => c.ws.on('close', code => r(code)));
  c.ws.send(JSON.stringify({ t: 'profile', name: big }));
  const code = await closed;
  assert.equal(code, 1009, 'message trop gros refusé');
});

test('fichiers statiques et en-têtes de sécurité', async () => {
  const r = await fetch(base + '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('content-security-policy'));
  const t = await fetch(base + '/../../etc/passwd');
  assert.notEqual(t.status, 200);
});
