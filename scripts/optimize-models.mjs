// Compresse les modèles animés exportés par Blender (meshopt + quantification) : ~4× plus légers.
// Usage : npm run models:optimize   (après tools/assets/characters.py et zombies.py)
import { readdirSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const dir = new URL('../client/public/models/', import.meta.url).pathname;
for (const f of readdirSync(dir)) {
  if (!/^(survivor|zombie)_.*\.glb$/.test(f)) continue;
  const src = join(dir, f), tmp = src + '.tmp.glb';
  execFileSync('npx', ['gltf-transform', 'meshopt', src, tmp], { stdio: 'inherit' });
  renameSync(tmp, src);
}
