// Serveur Dernier Survivant : site + jeu (fichiers statiques), API REST (comptes, classement) et WebSocket (/ws).
import http from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStore } from './store.js';
import { Auth } from './auth.js';
import { Hub } from './hub.js';
import { Social } from './social.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const STATIC = process.env.STATIC_DIR || join(ROOT, 'client', 'dist');
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const MAX_CONN_PER_IP = +process.env.MAX_CONN_PER_IP || 8;
const TRUST_PROXY = process.env.TRUST_PROXY !== 'false';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), gamepad=(self), fullscreen=(self)',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss: blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

const ipOf = req => (TRUST_PROXY && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || '?';
// Limitation de débit par adresse IP pour l'API (fenêtre glissante d'une minute)
const hits = new Map();
function limited(ip, key, max) {
  const k = ip + ':' + key, now = Date.now();
  let h = hits.get(k);
  if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; hits.set(k, h); }
  return ++h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 60000) hits.delete(k); }, 60000).unref();

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', d => { size += d.length; if (size > limit) { reject(new Error('trop gros')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const bearer = req => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : null; };

export async function start(opts = {}) {
  const store = opts.store || await createStore();
  const auth = new Auth(store);
  const hub = new Hub({ store, auth });
  const social = new Social({ store, hub });
  hub.social = social;
  // Routes des amis et des clubs (compte obligatoire) : [méthode, fonction]
  const SOCIAL = {
    '/api/friends': ['GET', u => social.friends(u)],
    '/api/friends/add': ['POST', (u, b) => social.request(u, b.name)],
    '/api/friends/accept': ['POST', (u, b) => social.accept(u, b.id)],
    '/api/friends/remove': ['POST', (u, b) => social.remove(u, b.id)],
    '/api/club': ['GET', u => social.myClub(u)],
    '/api/clubs': ['GET', (u, b, url) => social.search(url.searchParams.get('q'))],
    '/api/club/create': ['POST', (u, b) => social.create(u, b.name, b.desc)],
    '/api/club/join': ['POST', (u, b) => social.join(u, b.id)],
    '/api/club/leave': ['POST', u => social.leave(u)],
    '/api/club/kick': ['POST', (u, b) => social.kick(u, b.id)],
  };

  async function api(req, res, path, url) {
    const ip = ipOf(req);
    // CORS : autorise le site hébergé ailleurs (ex. GitHub Pages) s'il figure dans ALLOWED_ORIGINS
    const origin = req.headers.origin;
    if (origin && ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      if (path === '/api/health') return json(res, 200, { ok: true, online: hub.online, rooms: hub.rooms.size, store: store.kind });
      if (path === '/api/leaderboard' && req.method === 'GET') {
        if (limited(ip, 'lb', 60)) return json(res, 429, { error: 'Trop de requêtes.' });
        return json(res, 200, { players: await store.leaderboard(100), stats: await store.stats(), online: hub.online });
      }
      if ((path === '/api/register' || path === '/api/login') && req.method === 'POST') {
        if (limited(ip, 'auth', 12)) return json(res, 429, { error: 'Trop de tentatives, réessaie dans une minute.' });
        const b = await readBody(req);
        const r = path === '/api/register' ? await auth.register(b.name, b.pass) : await auth.login(b.name, b.pass);
        return json(res, r.ok ? 200 : 400, r.ok ? { token: r.token, user: r.user } : { error: r.error });
      }
      if (path === '/api/me' && req.method === 'GET') {
        const u = await auth.userFromToken(bearer(req));
        if (!u) return json(res, 401, { error: 'Non connecté.' });
        return json(res, 200, { user: hub.accountView(u) });
      }
      if (path === '/api/history' && req.method === 'GET') {
        const u = await auth.userFromToken(bearer(req));
        if (!u) return json(res, 401, { error: 'Non connecté.' });
        return json(res, 200, { matches: await store.history(u.id, 15) });
      }
      if (path === '/api/logout' && req.method === 'POST') { await auth.logout(bearer(req)); return json(res, 200, { ok: true }); }
      const route = SOCIAL[path];
      if (route && req.method === route[0]) {
        if (limited(ip, route[0] === 'GET' ? 'social' : 'socialw', route[0] === 'GET' ? 120 : 40)) return json(res, 429, { error: 'Trop de requêtes, réessaie dans une minute.' });
        const u = await auth.userFromToken(bearer(req));
        if (!u) return json(res, 401, { error: 'Connecte-toi à ton compte en ligne.' });
        const b = route[0] === 'POST' ? await readBody(req) : {};
        const r = await route[1](u, b && typeof b === 'object' ? b : {}, url);
        return json(res, r.ok ? 200 : 400, r.ok ? r : { error: r.error });
      }
      return json(res, 404, { error: 'Introuvable.' });
    } catch (e) {
      console.error('[api]', e.message);
      return json(res, 400, { error: 'Requête invalide.' });
    }
  }
  async function serveStatic(req, res, path) {
    if (path === '/') path = '/index.html';
    if (path === '/jouer' || path === '/play') path = '/play.html';
    if (path === '/classement') path = '/leaderboard.html';
    const file = normalize(join(STATIC, decodeURIComponent(path)));
    if (!file.startsWith(STATIC)) { res.writeHead(403, SECURITY); return res.end(); }
    let st;
    try { st = await fs.stat(file); } catch (e) { st = null; }
    if (!st || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY });
      return res.end('<!doctype html><meta charset="utf-8"><title>Introuvable</title><p style="font:16px system-ui;padding:40px">Page introuvable. <a href="/">Retour à l\'accueil</a></p>');
    }
    const immutable = path.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Content-Length': st.size,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', ...SECURITY,
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return api(req, res, url.pathname, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, SECURITY); return res.end(); }
    serveStatic(req, res, url.pathname);
  });

  const perIp = new Map();
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 4096, perMessageDeflate: false,
    verifyClient: (info, done) => {
      const origin = info.origin || '';
      if (ORIGINS.length && !ORIGINS.includes(origin)) return done(false, 403, 'Origine refusée');
      if (!ORIGINS.length && origin) {
        try { const h = new URL(origin).host; if (h !== info.req.headers.host && !/^localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(h)) return done(false, 403, 'Origine refusée'); } catch (e) { return done(false, 400); }
      }
      const ip = ipOf(info.req);
      if ((perIp.get(ip) || 0) >= MAX_CONN_PER_IP) return done(false, 429, 'Trop de connexions');
      done(true);
    },
  });
  wss.on('connection', (ws, req) => {
    const ip = ipOf(req);
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('close', () => { const n = (perIp.get(ip) || 1) - 1; if (n <= 0) perIp.delete(ip); else perIp.set(ip, n); });
    hub.attach(ws, ip);
  });
  // Détection des connexions mortes
  const hb = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 15000);

  await new Promise(r => server.listen(opts.port ?? PORT, opts.host ?? HOST, r));
  const addr = server.address();
  if (!opts.quiet) console.log(`[serveur] Dernier Survivant sur http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${addr.port} (stockage : ${store.kind})`);
  const stop = async () => {
    clearInterval(hb); hub.stop();
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    await new Promise(r => { server.close(() => r()); server.closeAllConnections?.(); });
    await store.close();
  };
  return { server, hub, store, port: addr.port, stop };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  start().then(s => {
    const bye = async () => { console.log('[serveur] arrêt…'); await s.stop(); process.exit(0); };
    process.on('SIGINT', bye); process.on('SIGTERM', bye);
  }).catch(e => { console.error(e); process.exit(1); });
}
