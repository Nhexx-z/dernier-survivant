// Particules d'ambiance par lieu (style.js → motes) : pollen doré dans la prairie, feuilles qui tombent en forêt,
// brume basse au cimetière, poussière dans le désert et en ville ; lucioles la nuit (prairie, forêt).
// Tout est calculé dans le shader à partir d'une graine par particule : aucun travail par image côté JavaScript.
import * as THREE from 'three';
import { style } from './style.js';

const N = 420;
const KIND = { pollen: 0, leaves: 1, mist: 2, dust: 3 };
// par type : nombre de particules visibles, taille (unités du monde), hauteur [min, max]
const CFG = {
  pollen: { n: 260, size: 3.2, h: [8, 70] },
  leaves: { n: 150, size: 7, h: [0, 170] },
  mist:   { n: 120, size: 2.6, h: [6, 60] },
  dust:   { n: 220, size: 3, h: [3, 50] },
};

export class Motes {
  constructor(core, nature) {
    this.core = core;
    const g = new THREE.BufferGeometry(), seed = new Float32Array(N * 4);
    for (let i = 0; i < N * 4; i++) seed[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.u = {
      uTime: nature.u.uTime, uWind: nature.u.uWind, uCenter: { value: new THREE.Vector2() }, uKind: { value: 0 }, uN: { value: 0 },
      uSize: { value: 3 }, uH: { value: new THREE.Vector2(8, 60) }, uScale: { value: 400 }, uNight: { value: 0 }, uFire: { value: 0 },
      uCol: { value: new THREE.Color() }, uRange: { value: new THREE.Vector2(1600, 1200) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: false,
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime, uKind, uN, uSize, uScale, uNight, uFire; uniform vec2 uWind, uCenter, uH, uRange;
        varying float vA; varying vec4 vS; varying float vRot; varying float vGlow;
        void main(){
          vS = aSeed;
          float idx = float(gl_VertexID);
          float on = step(idx, uN - 1.0);
          float t = uTime;
          vec2 drift = uWind * t * (uKind == 2.0 ? 6.0 : uKind == 1.0 ? 22.0 : uKind == 3.0 ? 40.0 : 9.0);
          vec2 sw = vec2(sin(t * 0.6 + aSeed.z * 31.0), cos(t * 0.47 + aSeed.w * 23.0)) * (uKind == 2.0 ? 30.0 : 14.0);
          // position enroulée autour de la caméra : la nuée suit la vue sans saut
          vec2 base = aSeed.xy * uRange + drift + sw;
          vec2 rel = mod(base - uCenter + uRange * 0.5, uRange) - uRange * 0.5;
          float y;
          if (uKind == 1.0) {          // feuilles : tombent en tournoyant puis recommencent
            float life = fract(t * (0.035 + aSeed.w * 0.03) + aSeed.z);
            y = mix(uH.y, uH.x, life);
            rel += vec2(sin(t * 1.7 + aSeed.z * 40.0), cos(t * 1.3 + aSeed.w * 30.0)) * 16.0;
            vA = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.92, 1.0, life));
          } else {
            y = mix(uH.x, uH.y, aSeed.w) + sin(t * (0.5 + aSeed.z) + aSeed.x * 50.0) * (uKind == 2.0 ? 3.0 : 8.0);
            vA = 1.0;
          }
          // estompé au bord de la nuée (pas d'apparition brutale)
          vec2 eb = abs(rel) / (uRange * 0.5);
          vA *= 1.0 - smoothstep(0.75, 1.0, max(eb.x, eb.y));
          // lucioles la nuit (une partie des particules)
          vGlow = uFire * step(aSeed.y, 0.45) * uNight;
          if (vGlow > 0.0) { y = 10.0 + aSeed.w * 45.0 + sin(t * 1.3 + aSeed.z * 20.0) * 10.0; vA *= 0.5 + 0.5 * sin(t * (2.0 + aSeed.z * 3.0) + aSeed.x * 60.0); }
          else vA *= 1.0 - uNight * (uKind == 2.0 ? 0.2 : 0.85);
          vRot = aSeed.z * 6.2832 + t * (uKind == 1.0 ? 2.0 + aSeed.w * 2.0 : 0.0);
          vec4 mv = modelViewMatrix * vec4(uCenter.x + rel.x, y, uCenter.y + rel.y, 1.0);
          gl_Position = projectionMatrix * mv;
          float sz = (vGlow > 0.0 ? 5.0 : uSize) * (0.6 + 0.8 * aSeed.z);
          gl_PointSize = on * sz * uScale / -mv.z;
          vA *= on;
        }`,
      fragmentShader: `
        uniform float uKind; uniform vec3 uCol;
        varying float vA; varying vec4 vS; varying float vRot; varying float vGlow;
        void main(){
          vec2 p = gl_PointCoord - 0.5;
          float a; vec3 c = uCol;
          if (vGlow > 0.0) {
            a = exp(-dot(p, p) * 22.0); c = vec3(0.85, 1.0, 0.35) * 2.2;
          } else if (uKind == 1.0) {                       // feuille : ellipse pointue qui tourne
            vec2 q = mat2(cos(vRot), -sin(vRot), sin(vRot), cos(vRot)) * p;
            q.y *= 2.2; a = 1.0 - smoothstep(0.32, 0.4, length(q) + abs(q.x) * 0.25);
            c = mix(vec3(0.75, 0.26, 0.05), vec3(0.95, 0.6, 0.12), vS.y);
            c *= 0.7 + 0.5 * step(0.0, q.x);
          } else if (uKind == 2.0) {                       // cimetière : spores pâles qui flottent
            a = exp(-dot(p, p) * 26.0) * 0.55;
          } else {                                         // pollen, poussière : point doux et lumineux
            a = exp(-dot(p, p) * 26.0) * (uKind == 0.0 ? 0.9 : 0.5);
          }
          a *= vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    core.scene.add(this.points);
    this.buildMist(nature);
    this.mapId = '';
  }
  // Brume basse (cimetière) : nappes horizontales très douces qui dérivent lentement, déchirées par le bruit
  buildMist(nature) {
    const M = 12, g = new THREE.InstancedBufferGeometry();
    g.copy(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    g.instanceCount = M;
    const sd = new Float32Array(M * 4);
    for (let i = 0; i < M * 4; i++) sd[i] = Math.random();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
    const U = { uTime: nature.u.uTime, uWind: nature.u.uWind, tNoise: nature.u.tNoise, uCenter: this.u.uCenter, uRange: this.u.uRange, uA: { value: 0 }, uNight: this.u.uNight };
    this.mistU = U;
    this.mist = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, fog: false,
      vertexShader: `
        attribute vec4 aSeed; uniform float uTime; uniform vec2 uWind, uCenter, uRange;
        varying vec2 vUv; varying vec2 vW; varying float vEdge;
        void main(){
          vec2 base = aSeed.xy * uRange + uWind * uTime * 7.0;
          vec2 rel = mod(base - uCenter + uRange * 0.5, uRange) - uRange * 0.5;
          vec2 eb = abs(rel) / (uRange * 0.5);
          vEdge = 1.0 - smoothstep(0.7, 1.0, max(eb.x, eb.y));
          float sz = 380.0 + aSeed.z * 420.0;
          vec3 wp = vec3(uCenter.x + rel.x, 10.0 + aSeed.w * 22.0, uCenter.y + rel.y) + vec3(position.x * sz * 1.6, 0.0, position.z * sz);
          vUv = uv; vW = wp.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tNoise; uniform float uTime, uA, uNight; uniform vec2 uWind, uCenter;
        varying vec2 vUv; varying vec2 vW; varying float vEdge;
        void main(){
          vec2 p = vUv - 0.5;
          float r = 1.0 - smoothstep(0.15, 0.5, length(p));
          float n = texture2D(tNoise, vW / 900.0 - uWind * uTime * 0.004).r * 0.65 + texture2D(tNoise, vW / 330.0 + uWind * uTime * 0.007).g * 0.35;
          // clairière autour du joueur : la brume ne gêne jamais la lecture du combat
          float a = r * smoothstep(0.5, 0.82, n) * vEdge * uA * smoothstep(160.0, 460.0, length(vW - uCenter));
          if (a < 0.004) discard;
          gl_FragColor = vec4(mix(vec3(0.78, 0.82, 0.92), vec3(0.4, 0.47, 0.62), uNight), a);  // la nuit, brume éclairée par la lune : bleutée et sombre
        }`,
    }));
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 4;
    this.mist.visible = false;
    this.core.scene.add(this.mist);
  }
  setMap(id) {
    if (id === this.mapId) return;
    this.mapId = id;
    const kind = style(id).motes || 'pollen', C = CFG[kind], U = this.u;
    U.uKind.value = KIND[kind];
    U.uN.value = C.n; U.uSize.value = C.size; U.uH.value.set(C.h[0], C.h[1]);
    U.uCol.value.set(kind === 'pollen' ? 0xfff2b0 : kind === 'mist' ? 0xd8e0f0 : kind === 'dust' ? 0xffe0b0 : 0xffffff);
    U.uFire.value = id === 'prairie' || id === 'foret' ? 1 : 0;
    this.points.visible = true;
    this.mist.visible = kind === 'mist';
  }
  update(cx, cz, night) {
    const core = this.core, U = this.u;
    U.uCenter.value.set(cx, cz);
    U.uRange.value.set(core.viewHX * 2 + 260, core.viewHZ * 2 + 360);
    U.uNight.value = Math.min(1, night * 1.4);
    this.mistU.uA.value = 0.07 + 0.02 * night;
    // taille des points : demi-hauteur de l'écran en pixels / tangente du demi-angle de vue
    U.uScale.value = core.H * 0.5 / Math.tan(THREE.MathUtils.degToRad(core.camera.fov / 2)) * core.renderer.getPixelRatio();
  }
}
