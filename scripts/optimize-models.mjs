// Compresse les modèles exportés par Blender (meshopt + quantification) : ~4× plus légers.
// Pour les décors, l'exporteur de Blender écrit un COLOR_0 blanc et les vraies couleurs de sommet dans COLOR_1 :
// on remet COLOR_1 à la place de COLOR_0 (le jeu lit COLOR_0).
// Usage : npm run models:optimize   (après tools/assets/characters.py, zombies.py et props.py)
//         node scripts/optimize-models.mjs props   (seulement les fichiers dont le nom commence ainsi)
import { readdirSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
const dir = new URL('../client/public/models/', import.meta.url).pathname;
const only = process.argv[2] || '';
for (const f of readdirSync(dir)) {
  if (!/^(survivor_|zombie_|props).*\.glb$/.test(f) || !f.startsWith(only)) continue;
  const src = join(dir, f), tmp = src + '.tmp.glb';
  if (f.startsWith('props')) {
    const io = new NodeIO(), doc = await io.read(src);
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
      const c1 = p.getAttribute('COLOR_1');
      if (c1) { p.setAttribute('COLOR_0', c1); p.setAttribute('COLOR_1', null); }
    }
    // Chaque objet devient un nœud racine « propre » (à l'origine, sans maillage) qui porte le maillage en enfant :
    // la quantification de meshopt range son échelle et son décalage dans le nœud du maillage, pas dans la racine.
    const scene = doc.getRoot().getDefaultScene();
    for (const n of scene.listChildren()) {
      const root = doc.createNode(n.getName()).setRotation(n.getRotation()).setScale(n.getScale());
      n.setName(n.getName() + '_m').setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
      scene.removeChild(n); root.addChild(n); scene.addChild(root);
    }
    for (const a of doc.getRoot().listAccessors()) if (!a.listParents().some(x => x.propertyType !== 'Root')) a.dispose();
    await io.write(src, doc);
  }
  execFileSync('npx', ['gltf-transform', 'meshopt', src, tmp], { stdio: 'inherit' });
  renameSync(tmp, src);
}
