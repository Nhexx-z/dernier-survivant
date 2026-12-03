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

/**
 * Clip exporté par Blender : la première clé est à l'image 1 (t = 1/24 s), pas à 0. Sans correction, chaque boucle
 * marque un arrêt à la jonction. On ramène la première clé à 0 et la durée à la dernière clé (qui reprend la pose
 * de départ : boucle continue). Sans effet sur un clip déjà normalisé.
 */
export function normClip(clip) {
  let t0 = Infinity, t1 = 0;
  for (const t of clip.tracks) if (t.times.length) { t0 = Math.min(t0, t.times[0]); t1 = Math.max(t1, t.times[t.times.length - 1]); }
  if (t0 === Infinity) return clip;
  // (les pistes d'un même clip partagent souvent le même tableau de temps : on en crée un nouveau par piste)
  if (t0 > 0) for (const t of clip.tracks) t.times = Float32Array.from(t.times, x => x - t0);
  clip.duration = t1 - t0;
  return clip;
}
