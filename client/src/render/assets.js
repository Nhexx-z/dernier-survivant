// Chargement des ressources graphiques (textures PBR, modèles glTF) avec cache et suivi de progression.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BASE = import.meta.env.BASE_URL || './';
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
let maxAniso = 8;

export function setAnisotropy(n) { maxAniso = n; }

/**
 * Texture de client/public/tex (chargée une seule fois).
 * @param name  nom du fichier sans extension (ex. 'grass_c')
 * @param srgb  true pour une couleur (albédo), false pour une donnée (normales, rugosité…)
 */
export function tex(name, srgb = !/_[nm]$/.test(name), repeat = true) {
  const key = 'tex:' + name;
  let e = cache.get(key);
  if (!e) {
    let done;
    const p = new Promise(res => { done = res; });
    const t = texLoader.load(BASE + 'tex/' + name + '.webp', () => done(t), undefined, () => { console.warn('texture absente :', name); done(t); });
    e = { t, p };
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    cache.set(key, e);
  }
  return e.t;
}
export function texReady(name) { tex(name); return cache.get('tex:' + name).p; }

/** Modèle glTF de client/public/models (promesse, mise en cache). */
export function model(name) {
  const key = 'glb:' + name;
  let e = cache.get(key);
  if (!e) {
    e = gltfLoader.loadAsync(BASE + 'models/' + name + '.glb');
    cache.set(key, e);
  }
  return e;
}
