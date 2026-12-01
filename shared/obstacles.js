// Décor déterministe de chaque lieu + obstacles solides pour les collisions.
// Le client s'en sert pour dessiner, le serveur pour les collisions : les deux voient le même monde.
import { hash } from './rng.js';
import { TAU } from './data.js';

export const CITY_TILE = 512;
export const MAP_PROPS = {
  prairie:   { cell: 300, dens: 0.36, kinds: [['rock', 2], ['bush', 3], ['stump', 1], ['crate', 1], ['grave', 0.6], ['barrel', 0.8], ['tree', 1.3]] },
  foret:     { cell: 190, dens: 0.55, kinds: [['tree', 4], ['pine', 3.5], ['log', 1], ['mushroom', 1.5], ['stump', 1], ['fern', 1.5], ['rock', 0.8]] },
  desert:    { cell: 280, dens: 0.4,  kinds: [['cactus', 3], ['sandrock', 2], ['skull', 1], ['tumbleweed', 1], ['drybush', 1.5], ['barrel', 0.4]] },
  cimetiere: { cell: 210, dens: 0.62, kinds: [['grave', 4], ['cross', 3], ['deadtree', 1.4], ['pumpkin', 1], ['coffin', 0.7], ['drybush', 1]] },
};
// Rayon de collision de chaque type (0 = on passe à travers : buissons, fougères…)
export const SOLID = {
  rock: 17, sandrock: 19, stump: 11, crate: 14, grave: 11, barrel: 11, tree: 11, pine: 10, deadtree: 9, log: 13,
  cactus: 9, cross: 6, coffin: 14, pumpkin: 9, lamp: 5, hydrant: 7, trash: 10, dumpster: 24, car: 24, carB: 24, carC: 24,
};
export const LIGHTS = { lamp: 1, pumpkin: 0.7 };

function pickW(list, r) {
  let tot = 0;
  for (const it of list) tot += it[1];
  let x = r * tot;
  for (const it of list) { if (x < it[1]) return it[0]; x -= it[1]; }
  return list[list.length - 1][0];
}
function cityProps(cx, cy, arr) {
  const T = CITY_TILE, X = cx * T, Y = cy * T, h = k => hash(cx, cy, k);
  const cars = ['car', 'carB', 'carC'];
  for (const [dx, dy] of [[186, 186], [326, 186], [186, 326], [326, 326]]) arr.push({ kind: 'lamp', x: X + dx, y: Y + dy, rot: 0, sc: 1 });
  if (h(1) < 0.75) {
    const left = h(2) < 0.5, lane = h(4) < 0.5 ? -28 : 28;
    arr.push({ kind: cars[Math.floor(h(5) * 3)], x: X + (left ? 40 + h(3) * 100 : 370 + h(3) * 100), y: Y + 256 + lane, rot: (lane < 0 ? Math.PI : 0) + (h(6) - 0.5) * 0.3, sc: 1 });
  }
  if (h(7) < 0.6) {
    const top = h(8) < 0.5, lane = h(10) < 0.5 ? -28 : 28;
    arr.push({ kind: cars[Math.floor(h(11) * 3)], x: X + 256 + lane, y: Y + (top ? 40 + h(9) * 100 : 370 + h(9) * 100), rot: (lane < 0 ? -Math.PI / 2 : Math.PI / 2) + (h(12) - 0.5) * 0.3, sc: 1 });
  }
  arr.push({ kind: 'hydrant', x: X + 187, y: Y + 60 + h(13) * 100, rot: 0, sc: 1 });
  if (h(14) < 0.7) arr.push({ kind: 'trash', x: X + 350 + h(15) * 130, y: Y + 324, rot: 0, sc: 1 });
  if (h(16) < 0.5) arr.push({ kind: 'cone', x: X + 215 + h(17) * 80, y: Y + 220 + h(18) * 70, rot: 0, sc: 1 });
  if (h(19) < 0.55) arr.push({ kind: 'dumpster', x: X + 105 + h(20) * 40, y: Y + 110 + h(21) * 30, rot: h(22) < 0.5 ? 0 : Math.PI / 2, sc: 1 });
  if (h(23) < 0.5) arr.push({ kind: 'crate', x: X + 400 + h(24) * 60, y: Y + 400 + h(25) * 60, rot: 0, sc: 1 });
  if (h(26) < 0.4) arr.push({ kind: 'barrel', x: X + 120 + h(27) * 40, y: Y + 400 + h(28) * 60, rot: 0, sc: 1 });
}

export class PropField {
  constructor(mapId, clearRadius = 0) {
    this.map = mapId;
    this.cell = mapId === 'ville' ? CITY_TILE : MAP_PROPS[mapId].cell;
    this.cache = new Map();
    this.clear = clearRadius; // zone dégagée autour de l'origine (point d'apparition)
  }
  props(cx, cy) {
    const key = cx * 100003 + cy;
    let arr = this.cache.get(key);
    if (arr) return arr;
    arr = [];
    if (this.map === 'ville') cityProps(cx, cy, arr);
    else {
      const cfg = MAP_PROPS[this.map], C = cfg.cell;
      for (let slot = 0; slot < 2; slot++) {
        const o = slot * 10;
        if (hash(cx, cy, 1 + o) > cfg.dens * (slot ? 0.45 : 1)) continue;
        const kind = pickW(cfg.kinds, hash(cx, cy, 2 + o));
        const spin = kind === 'log' || kind === 'coffin' || kind === 'tumbleweed' || kind === 'skull';
        arr.push({ kind, x: cx * C + 30 + hash(cx, cy, 3 + o) * (C - 60), y: cy * C + 30 + hash(cx, cy, 4 + o) * (C - 60),
          rot: spin ? hash(cx, cy, 6 + o) * TAU : 0, sc: 0.85 + hash(cx, cy, 5 + o) * 0.35 });
      }
    }
    if (this.clear > 0) arr = arr.filter(p => p.x * p.x + p.y * p.y > this.clear * this.clear);
    // identifiant stable de chaque objet (arbres coupés en Défense de base)
    arr.forEach((p, i) => { p.key = cx + ',' + cy + ',' + i; });
    for (const p of arr) {
      p.gone = !!(this.removed && this.removed.has(p.key));
      p.solid = p.gone ? 0 : (SOLID[p.kind] || 0) * p.sc;
    }
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(key, arr);
    return arr;
  }
  // Repousse un cercle (x, y, r) hors des obstacles solides. Renvoie [x, y].
  collide(x, y, r, out) {
    const C = this.cell, cx0 = Math.floor((x - 60) / C), cx1 = Math.floor((x + 60) / C);
    const cy0 = Math.floor((y - 60) / C), cy1 = Math.floor((y + 60) / C);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      for (const p of this.props(cx, cy)) {
        if (!p.solid) continue;
        if (p.kind === 'car' || p.kind === 'carB' || p.kind === 'carC') {
          // Une voiture = deux cercles le long de son axe
          const ca = Math.cos(p.rot) * 20, sa = Math.sin(p.rot) * 20;
          for (const s of [-1, 1]) ({ x, y } = pushOut(x, y, r, p.x + ca * s, p.y + sa * s, p.solid));
        } else ({ x, y } = pushOut(x, y, r, p.x, p.y, p.solid));
      }
    }
    out[0] = x; out[1] = y;
    return out;
  }
}
const PO = { x: 0, y: 0 };
function pushOut(x, y, r, px, py, pr) {
  const dx = x - px, dy = y - py, rr = r + pr, d2 = dx * dx + dy * dy;
  PO.x = x; PO.y = y;
  if (d2 >= rr * rr) return PO;
  const d = Math.sqrt(d2) || 0.001, k = (rr - d) / d;
  PO.x = x + dx * k; PO.y = y + dy * k;
  return PO;
}
