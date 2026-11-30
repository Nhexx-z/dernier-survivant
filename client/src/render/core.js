// Cœur du rendu : moteur Three.js, caméra, lumières, ciel, brouillard, post-traitement, profils de qualité.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

THREE.ColorManagement.legacyMode = false;

export const QUALITY = {
  low:    { label: 'Basse',   ratio: 0.8,  shadows: 0,    bloom: false, grass: 0.35, lights: 2, aa: false },
  medium: { label: 'Moyenne', ratio: 1.0,  shadows: 1024, bloom: false, grass: 0.65, lights: 3, aa: true },
  high:   { label: 'Haute',   ratio: 1.5,  shadows: 2048, bloom: true,  grass: 1.0,  lights: 5, aa: true },
  ultra:  { label: 'Ultra',   ratio: 2.0,  shadows: 4096, bloom: true,  grass: 1.4,  lights: 6, aa: true },
};
// Ambiance de chaque lieu (ciel, horizon, lumière, nuit)
export const ENV = {
  prairie:   { top: 0x5fa8e8, hor: 0xbfe2f6, hs: 0xe4f3ff, hg: 0x55703a, sun: 0xfff0d2, ntop: 0x050a1f, nhor: 0x10204a },
  foret:     { top: 0x6e9fb3, hor: 0xb4d3b8, hs: 0xd6ecd0, hg: 0x2f4a22, sun: 0xffe2b0, ntop: 0x03100c, nhor: 0x0b2219 },
  ville:     { top: 0x7f9bc2, hor: 0xd0d9e4, hs: 0xe9f0f8, hg: 0x4f535c, sun: 0xfff1de, ntop: 0x07061a, nhor: 0x1b1638 },
  desert:    { top: 0x6aa5e0, hor: 0xf6dfb0, hs: 0xfff3d6, hg: 0x9a7440, sun: 0xffdca0, ntop: 0x0f0820, nhor: 0x3a1c40 },
  cimetiere: { top: 0x2a2f4d, hor: 0x6c7194, hs: 0xa6abd0, hg: 0x25242e, sun: 0xb9bcff, ntop: 0x07041a, nhor: 0x1d1238 },
};
export const CAM_EL = 0.98; // inclinaison de la caméra de jeu (~56°) : on voit le côté des personnages

// Passe finale : tone mapping ACES, sRGB, vignette et léger étalonnage
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uExposure: { value: 0.95 }, uVignette: { value: 0.35 }, uRed: { value: 0 }, uWarm: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uExposure, uVignette, uRed, uWarm; varying vec2 vUv;
    vec3 aces(vec3 x){ x *= uExposure; x = (x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14); return clamp(x,0.0,1.0); }
    vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = aces(c);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = clamp(mix(vec3(l), c, 1.14), 0.0, 1.0); c = clamp((c - 0.5) * 1.07 + 0.5, 0.0, 1.0);
      c = toSRGB(c);
      vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.2, length(d * vec2(1.15, 1.0)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c = mix(c, c * vec3(1.15, 0.55, 0.5) + vec3(0.18, 0.0, 0.0), uRed * (1.0 - v));
      c = mix(c, c * vec3(1.08, 0.92, 0.82) + vec3(0.06, 0.02, 0.0), uWarm * (1.0 - v * 0.6));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Core {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.mobile = !!opts.mobile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputEncoding = THREE.sRGBEncoding;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(0xbfe2f6);
    this.scene.fog = new THREE.Fog(this.fogColor, 800, 2400);
    this.scene.background = this.fogColor;
    this.camera = new THREE.PerspectiveCamera(40, 1, 20, 12000);
    this.camT = { x: 0, z: 0 };
    this.camDist = 900; this.viewHX = 600; this.viewHZ = 500;
    this.W = 1; this.H = 1;
    this.buildLights();
    this.buildSky();
    this.composer = null; this.bloom = null; this.final = null;
    this.qualityId = 'high'; this.q = QUALITY.high;
    this.contextLost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.contextLost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this.setQuality(this.qualityId, true); });
  }
  buildLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.8);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 1.2;
    this.sun.shadow.camera.near = 50; this.sun.shadow.camera.far = 3400;
    this.flash = new THREE.SpotLight(0xfff0cc, 0, 1100, 0.62, 0.55, 1);
    this.fill = new THREE.PointLight(0xffe2b0, 0, 420, 1.5);
    this.muzzle = new THREE.PointLight(0xffc04a, 0, 260, 2);
    this.booms = [0, 1].map(() => new THREE.PointLight(0xff8a2a, 0, 800, 1.4));
    this.pool = [];
    for (let i = 0; i < 6; i++) this.pool.push(new THREE.PointLight(0xffc06b, 0, 330, 1.6));
    s.add(this.hemi, this.sun, this.sun.target, this.flash, this.flash.target, this.fill, this.muzzle, ...this.booms, ...this.pool);
  }
  // Dôme de ciel : dégradé zénith → horizon (le brouillard prend la couleur de l'horizon)
  buildSky() {
    this.skyU = { uTop: { value: new THREE.Color(0x5fa8e8) }, uHor: { value: new THREE.Color(0xbfe2f6) }, uStars: { value: 0 }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 uTop, uHor; uniform float uStars, uTime; varying vec3 vDir;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main(){
          float y = clamp(vDir.y, 0.0, 1.0);
          vec3 c = mix(uHor, uTop, pow(y, 0.55));
          if (uStars > 0.0) { vec3 q = floor(vDir * 380.0); float s = step(0.9975, h(q)) * smoothstep(0.05, 0.4, y); c += s * uStars * (0.6 + 0.4 * sin(uTime * 2.0 + h(q) * 30.0)); }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 32, 16), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }
  setQuality(id, force) {
    if (!QUALITY[id]) id = 'high';
    if (id === this.qualityId && !force && this.composer !== undefined && this._qInit) return;
    this._qInit = true;
    this.qualityId = id; this.q = QUALITY[id];
    const q = this.q, r = this.renderer;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    r.setPixelRatio(Math.min(dpr, q.ratio * (dpr > 1 ? 1 : 1)) || 1);
    r.shadowMap.enabled = q.shadows > 0;
    this.sun.castShadow = q.shadows > 0;
    if (q.shadows) { this.sun.shadow.mapSize.set(q.shadows, q.shadows); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    r.shadowMap.type = id === 'medium' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
    for (let i = 0; i < this.pool.length; i++) this.pool[i].visible = i < q.lights;
    if (this.composer) { this.composer.dispose?.(); this.composer = null; }
    if (q.bloom) {
      const size = r.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.aa ? 4 : 0 });
      this.composer = new EffectComposer(r, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.45, 0.5, 1.25);
      this.composer.addPass(this.bloom);
      this.final = new ShaderPass(FinalShader);
      this.composer.addPass(this.final);
    }
    this.resize(this.W, this.H);
  }
  resize(W, H) {
    this.W = W; this.H = H;
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(W, H);
    this.computeView();
  }
  // Distance de caméra et emprise au sol visible (pour les apparitions hors écran et le culling)
  computeView() {
    const cam = this.camera, a = this.W / this.H, vext = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const portrait = a < 1;
    const minW = portrait ? 520 : 980;
    this.camDist = THREE.MathUtils.clamp(Math.max(minW / (vext * a), 640 / vext), 640, 1900);
    cam.clearViewOffset();
    cam.position.set(0, Math.sin(CAM_EL) * this.camDist, Math.cos(CAM_EL) * this.camDist);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    let mx = 0, mz = 0;
    const V = new THREE.Vector3();
    for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      V.set(nx, ny, 0.5).unproject(cam).sub(cam.position).normalize();
      if (V.y > -0.08) V.y = -0.08;
      const t = -cam.position.y / V.y;
      mx = Math.max(mx, Math.abs(cam.position.x + V.x * t));
      mz = Math.max(mz, Math.abs(cam.position.z + V.z * t));
    }
    this.viewHX = mx; this.viewHZ = mz;
    this.scene.fog.near = this.camDist * 1.15; this.scene.fog.far = this.camDist * 3.2;
  }
  // Ambiance : couleurs du ciel, des lumières et du brouillard selon le lieu et la nuit
  setAtmosphere(mapId, night, ts) {
    const E = ENV[mapId] || ENV.prairie, U = this.skyU;
    const k = Math.min(1, night * 1.15);
    U.uTop.value.setHex(E.top).lerp(TMP.setHex(E.ntop), k);
    U.uHor.value.setHex(E.hor).lerp(TMP.setHex(E.nhor), k);
    U.uStars.value = Math.max(0, night - 0.3) * 1.6;
    U.uTime.value = ts;
    this.fogColor.copy(U.uHor.value);
    this.hemi.color.setHex(E.hs); this.hemi.groundColor.setHex(E.hg);
    this.hemi.intensity = 0.62 * (1 - night) + 0.3 * night;
    if (night > 0) this.hemi.color.lerp(MOON, night * 0.6);
    this.sun.color.setHex(E.sun).lerp(MOON, night);
    this.sun.intensity = 1.75 * (1 - night) + 0.5 * night;
    const cx = this.camT.x, cz = this.camT.z;
    this.sun.position.set(cx - 420, 950, cz + 520);
    this.sun.target.position.set(cx, 0, cz);
    const R = Math.max(this.viewHX, this.viewHZ) + 260, sc = this.sun.shadow.camera;
    if (sc.right !== R) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.updateProjectionMatrix(); }
    this.sky.position.set(this.camera.position.x, 0, this.camera.position.z);
  }
  render(fx) {
    if (this.contextLost) return;
    if (this.composer) {
      this.final.uniforms.uRed.value = fx ? fx.red : 0;
      this.final.uniforms.uWarm.value = fx ? fx.warm : 0;
      this.final.uniforms.uVignette.value = fx && fx.menu ? 0.25 : 0.38;
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }
  project(x, h, z, out) {
    PV.set(x, h, z).project(this.camera);
    out.x = (PV.x + 1) * 0.5 * this.W; out.y = (1 - PV.y) * 0.5 * this.H; out.ok = PV.z < 1;
    return out;
  }
  // Point du sol sous un pixel de l'écran (visée à la souris)
  groundAt(sx, sy, out) {
    PV.set(sx / this.W * 2 - 1, -(sy / this.H) * 2 + 1, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    if (PV.y > -0.01) return null;
    const t = -this.camera.position.y / PV.y;
    out.x = this.camera.position.x + PV.x * t; out.y = this.camera.position.z + PV.z * t;
    return out;
  }
}
const TMP = new THREE.Color(), MOON = new THREE.Color(0x8090ff), PV = new THREE.Vector3();
