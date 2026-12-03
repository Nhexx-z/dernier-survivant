// Extrait les icônes Lucide utilisées par le jeu vers client/src/ui/lucide.gen.js (licence ISC, voir LICENSES.md).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'node_modules/lucide-static/icons');
const names = ['heart', 'heart-pulse', 'shield', 'swords', 'sword', 'timer', 'coins', 'gem', 'settings', 'users', 'user', 'trophy', 'play', 'pause',
  'volume-2', 'volume-x', 'skull', 'zap', 'flame', 'rocket', 'crosshair', 'magnet', 'footprints', 'book-open', 'syringe', 'dice-5', 'wind', 'bomb',
  'tornado', 'angry', 'lock', 'lock-open', 'pencil', 'x', 'chevron-left', 'chevron-right', 'map', 'store', 'scroll-text', 'star', 'log-in', 'log-out',
  'globe', 'wifi', 'wifi-off', 'refresh-cw', 'check', 'plus', 'gamepad-2', 'keyboard', 'monitor', 'medal', 'crown', 'target', 'loader-circle', 'copy',
  'door-open', 'sparkles', 'circle-help', 'trees', 'fence', 'brick-wall', 'hammer', 'axe', 'castle', 'tree-pine', 'building-2', 'ghost', 'sun', 'moon', 'clock', 'flag', 'info', 'triangle-alert', 'circle-check',
  'biceps-flexed', 'gauge', 'expand', 'briefcase-medical', 'sprout', 'mouse-pointer-2', 'arrow-left', 'list', 'history', 'chart-column', 'gift',
  'hourglass', 'radio', 'house', 'mail', 'eye', 'smartphone', 'maximize', 'film', 'award', 'circle-dot', 'flame-kindling', 'shield-half', 'mountain',
  'newspaper', 'ticket', 'user-plus', 'user-minus', 'user-check', 'user-x', 'search', 'send', 'calendar', 'chevron-down'];
const out = {};
for (const n of names) {
  const svg = readFileSync(join(dir, n + '.svg'), 'utf8');
  const inner = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[\s\S]*?>/, '').replace(/<\/svg>[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
  out[n] = inner;
}
writeFileSync(join(root, 'client/src/ui/lucide.gen.js'),
  '// Généré par scripts/build-icons.mjs à partir de lucide-static (ISC). Ne pas modifier à la main.\nexport default ' + JSON.stringify(out, null, 0) + ';\n');
console.log('icônes :', Object.keys(out).length);
