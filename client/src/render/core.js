// Cœur du rendu : moteur Three.js, caméra, ciel physique, éclairage basé sur l'image (IBL), ombres,
// brouillard, chaîne de post-traitement (occlusion ambiante GTAO, bloom, étalonnage filmique) et profils de qualité.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export const QUALITY = {
  low:    { label: 'Basse',   ratio: 0.85, shadows: 1024, post: false, ao: 0,   bloom: false, grass: 0.35, lights: 2, msaa: 0 },
  medium: { label: 'Moyenne', ratio: 1.0,  shadows: 2048, post: true,  ao: 0,   bloom: false, grass: 0.65, lights: 3, msaa: 4 },
  high:   { label: 'Haute',   ratio: 1.25, shadows: 4096, post: true,  ao: 0.5, bloom: true,  grass: 1.0,  lights: 5, msaa: 4 },
  ultra:  { label: 'Ultra',   ratio: 2.0,  shadows: 4096, post: true,  ao: 1,   bloom: true,  grass: 1.4,  lights: 6, msaa: 4 },
};

// Atmosphère de chaque lieu : position du soleil, ciel (diffusion de Rayleigh/Mie), lumière, brouillard, étalonnage.
// el/az en degrés ; sun/fog en couleurs ; exp = exposition ; grade = [saturation, contraste, teinte des ombres, teinte des hautes lumières]
export const ENV = {
  prairie:   { el: 44, az: -58, turb: 2.4, ray: 1.3, mie: 0.004, sun: 0xffdcaa, sunI: 3.3, hemi: [0x9cc0ff, 0x5a6a2c, 1.05], env: 0.5, fog: 0xc8dce8, haze: 0.8, exp: 1.6,
    grade: [0.98, 1.06, 0x2a3a7a, 0xfff0d0], cloud: 0.24 },
  foret:     { el: 40, az: -52, turb: 3.2, ray: 1.5, mie: 0.005, sun: 0xffd9a0, sunI: 3.1, hemi: [0x8ebcd8, 0x3a4a22, 1.0], env: 0.5, fog: 0xa8c4b8, haze: 0.85, exp: 1.65,
    grade: [1.1, 1.07, 0x1c3a5a, 0xffecc0], cloud: 0.26 },
  ville:     { el: 50, az: -50, turb: 3.6, ray: 1.2, mie: 0.005, sun: 0xffe4bc, sunI: 3.2, hemi: [0xa4c0f0, 0x5a5a50, 1.0], env: 0.55, fog: 0xc8d2e2, haze: 0.8, exp: 1.6,
    grade: [1.06, 1.06, 0x2a3a70, 0xfff0d8], cloud: 0.2 },
  desert:    { el: 40, az: -52, turb: 4.2, ray: 1.0, mie: 0.004, sun: 0xffd8a0, sunI: 3.4, hemi: [0xa8c4f8, 0xb07a4a, 0.95], env: 0.5, fog: 0xf0d8b8, haze: 0.75, exp: 1.4,
    grade: [1.1, 1.05, 0x4a3a7a, 0xfff0d0], cloud: 0.16 },
  cimetiere: { el: 26, az: -62, turb: 6, ray: 2.6, mie: 0.01, sun: 0xffa868, sunI: 3.0, hemi: [0x8a8cd8, 0x3a3040, 1.05], env: 0.5, fog: 0x8a80a8, haze: 0.9, exp: 1.7,
    grade: [1.06, 1.08, 0x3a2c78, 0xffd0a0], cloud: 0.2 },
};
export const CAM_EL = 0.98; // inclinaison de la caméra de jeu (~56°) : on voit le côté des personnages

// Passe finale : ombres de nuages qui glissent sur le paysage (position reconstruite depuis la profondeur),
// exposition, tone mapping « neutre » (garde la saturation et la teinte des couleurs peintes),
// étalonnage (saturation, contraste, ombres froides / lumières chaudes), vignette.
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, tNoise: { value: null }, uInvVP: { value: new THREE.Matrix4() },
    uExposure: { value: 1 }, uVignette: { value: 0.32 }, uRed: { value: 0 }, uWarm: { value: 0 },
    uSat: { value: 1 }, uCon: { value: 1 }, uShadow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color(1, 1, 1) },
    uTime: { value: 0 }, uCloud: { value: 0 }, uCloudOff: { value: new THREE.Vector2() },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth, tNoise; uniform mat4 uInvVP;
    uniform float uExposure, uVignette, uRed, uWarm, uSat, uCon, uTime, uCloud; uniform vec2 uCloudOff;
    uniform vec3 uShadow, uHigh; varying vec2 vUv;
    vec3 neutral(vec3 c){
      float x = min(c.r, min(c.g, c.b)); float off = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= off;
      float peak = max(c.r, max(c.g, c.b)); const float sc = 0.76;
      if (peak < sc) return c;
      const float d = 1.0 - sc; float np = 1.0 - d * d / (peak + d - sc); c *= np / peak;
      float g = 1.0 - 1.0 / (0.15 * (peak - np) + 1.0); return mix(c, vec3(np), g);
    }
    vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uCloud > 0.0) {
        float z = texture2D(tDepth, vUv).r;
        vec4 w = uInvVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); w /= w.w;
        float cl = texture2D(tNoise, w.xz / 3600.0 + uCloudOff).r * 0.7 + texture2D(tNoise, w.xz / 1300.0 + uCloudOff * 1.7).g * 0.3;
        cl = smoothstep(0.48, 0.72, cl);
        float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= 1.0 - uCloud * cl * smoothstep(0.02, 0.35, l0 * uExposure);
        c = mix(c, c * vec3(0.92, 0.96, 1.08), uCloud * cl);
      }
      c = neutral(c * uExposure);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = clamp((c - 0.5) * uCon + 0.5, 0.0, 1.0);
      // ombres froides, lumières chaudes (selon le lieu)
      c *= mix(uShadow * 2.0 + 0.4, uHigh, smoothstep(0.0, 0.7, l)) * 0.5 + 0.5;
      c = toSRGB(clamp(c, 0.0, 1.0));
      float v = smoothstep(0.92, 0.25, length(d * vec2(1.15, 1.0)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c = mix(c, c * vec3(1.15, 0.5, 0.45) + vec3(0.16, 0.0, 0.0), uRed * (1.0 - v * 0.8));
      c = mix(c, c * vec3(1.08, 0.92, 0.82) + vec3(0.05, 0.02, 0.0), uWarm * (1.0 - v * 0.6));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const DEG = Math.PI / 180;

export class Core {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.mobile = !!opts.mobile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(0xbcccd4);
    this.scene.fog = new THREE.Fog(this.fogColor, 800, 2400);
    this.scene.background = this.fogColor;
    this.camera = new THREE.PerspectiveCamera(40, 1, 10, 14000);
    this.camT = { x: 0, z: 0 };
    this.camDist = 900; this.viewHX = 600; this.viewHZ = 500;
    this.W = 1; this.H = 1;
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envKey = '';
    this.grade = { sat: 1, con: 1, exp: 1 };
    this.buildLights();
    this.buildSky();
    this.post = null;
    this.qualityId = 'high'; this.q = QUALITY.high;
    this.contextLost = false;
    this.menuFog = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.contextLost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this.envKey = ''; this.setQuality(this.qualityId, true); });
  }
  get composer() { return this.post; }
  buildLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.6);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.9;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 50; this.sun.shadow.camera.far = 4200;
    // Lumières ponctuelles : décroissance « fenêtre » (portée maîtrisée) plutôt qu'en carré inverse
    const P = (c, d) => { const l = new THREE.PointLight(c, 0, d, 0); return l; };
    this.flash = new THREE.SpotLight(0xfff0cc, 0, 1100, 0.6, 0.6, 0);
    this.fill = P(0xffe2b0, 420);
    this.muzzle = P(0xffc04a, 280);
    this.booms = [0, 1].map(() => P(0xff8a2a, 800));
    this.pool = [];
    for (let i = 0; i < 6; i++) this.pool.push(P(0xffc06b, 330));
    s.add(this.hemi, this.sun, this.sun.target, this.flash, this.flash.target, this.fill, this.muzzle, ...this.booms, ...this.pool);
  }
  // Ciel physique (Preetham) + voûte nocturne étoilée par-dessus, en fondu
  buildSky() {
    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.material.depthWrite = false;
    this.sky.material.fog = false;
    this.scene.add(this.sky);
    this.nightU = { uNight: { value: 0 }, uTime: { value: 0 }, uTop: { value: new THREE.Color(0x02040c) }, uHor: { value: new THREE.Color(0x0d1430) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.nightU, side: THREE.BackSide, depthWrite: false, transparent: true, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 uTop, uHor; uniform float uNight, uTime; varying vec3 vDir;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main(){
          float y = clamp(vDir.y, 0.0, 1.0);
          vec3 c = mix(uHor, uTop, pow(y, 0.5));
          vec3 q = floor(vDir * 420.0); float s = step(0.9978, h(q)) * smoothstep(0.04, 0.35, y);
          c += s * (0.5 + 0.5 * sin(uTime * 2.0 + h(q) * 30.0)) * vec3(0.9, 0.95, 1.0) * 1.5;
          gl_FragColor = vec4(c, uNight);
        }`,
    });
    this.nightSky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), mat);
    this.nightSky.frustumCulled = false; this.nightSky.renderOrder = -9;
    this.scene.add(this.nightSky);
    this.sunDir = new THREE.Vector3(0, 1, 0);
  }
  // Carte d'environnement (éclairage indirect et reflets) calculée depuis le ciel du lieu
  updateEnv(E) {
    const key = E.el + ':' + E.az + ':' + E.turb;
    if (key === this.envKey) return;
    this.envKey = key;
    const sc = new THREE.Scene();
    const sky = new Sky(); sky.scale.setScalar(1000);
    Object.assign(sky.material.uniforms.turbidity, { value: E.turb });
    sky.material.uniforms.rayleigh.value = E.ray;
    sky.material.uniforms.mieCoefficient.value = E.mie;
    sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    sc.add(sky);
    // Sol neutre sous l'horizon (sinon l'hémisphère inférieur est noir)
    const g = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(E.hemi[1]).multiplyScalar(0.6) }));
    g.position.y = -20; sc.add(g);
    const rt = this.pmrem.fromScene(sc, 0.03, 1, 2000);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    sky.geometry.dispose(); sky.material.dispose(); g.geometry.dispose(); g.material.dispose();
  }
  setQuality(id, force) {
    if (!QUALITY[id]) id = 'high';
    if (id === this.qualityId && !force && this._qInit) return;
    this._qInit = true;
    this.qualityId = id; this.q = QUALITY[id];
    const q = this.q, r = this.renderer;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    r.setPixelRatio(Math.max(0.5, Math.min(dpr, q.ratio)));
    r.shadowMap.enabled = q.shadows > 0;
    this.sun.castShadow = q.shadows > 0;
    if (q.shadows) { this.sun.shadow.mapSize.set(q.shadows, q.shadows); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    r.shadowMap.type = id === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
    for (let i = 0; i < this.pool.length; i++) this.pool[i].visible = i < q.lights;
    this.disposePost();
    if (q.post) this.buildPost();
    this.resize(this.W, this.H);
  }
  disposePost() {
    const P = this.post;
    if (!P) return;
    P.sceneRT.dispose(); P.rtA.dispose();
    if (P.gtao) P.gtao.dispose();
    if (P.bloom) P.bloom.dispose();
    P.quad.dispose();
    this.post = null;
  }
  // Chaîne : scène (HDR, MSAA, profondeur) → GTAO → bloom → passe finale vers l'écran
  buildPost() {
    const r = this.renderer, q = this.q;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const depth = new THREE.DepthTexture(size.x, size.y);
    depth.type = THREE.UnsignedIntType;
    const sceneRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.msaa, depthTexture: depth });
    const rtA = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    const P = { sceneRT, rtA, gtao: null, bloom: null };
    if (q.ao) {
      const g = new GTAOPass(this.scene, this.camera, Math.round(size.x * q.ao), Math.round(size.y * q.ao));
      g.setGBuffer(depth);
      g.updateGtaoMaterial({ radius: 22, distanceExponent: 1.6, thickness: 6, scale: 1.15, samples: q.ao >= 1 ? 16 : 12, distanceFallOff: 1, screenSpaceRadius: false });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      g.blendIntensity = 0.92;
      P.gtao = g;
    }
    if (q.bloom) P.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 1.1);
    P.mat = new THREE.ShaderMaterial(THREE.UniformsUtils.clone ? { ...FinalShader, uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms) } : FinalShader);
    P.mat.depthTest = false; P.mat.depthWrite = false;
    P.quad = new FullScreenQuad(P.mat);
    this.post = P;
  }
  resize(W, H) {
    this.W = W; this.H = H;
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    const P = this.post;
    if (P) {
      const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      P.sceneRT.setSize(s.x, s.y); P.rtA.setSize(s.x, s.y);
      if (P.gtao) P.gtao.setSize(Math.round(s.x * this.q.ao), Math.round(s.y * this.q.ao));
      if (P.bloom) P.bloom.setSize(s.x, s.y);
    }
    this.computeView();
  }
  // Distance de caméra et emprise au sol visible (pour les apparitions hors écran et le culling)
  computeView() {
    const cam = this.camera, a = this.W / this.H, vext = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const portrait = a < 1;
    const minW = portrait ? 520 : 980;
    // téléphone en paysage : caméra un peu plus proche (personnages lisibles sur petit écran)
    const minH = this.touchView && !portrait ? 530 : 640;
    this.camDist = THREE.MathUtils.clamp(Math.max(minW / (vext * a), minH / vext), 530, 1900);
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
  }
  // Ambiance : ciel, soleil (ou lune), lumière d'ambiance, brouillard et étalonnage selon le lieu et la nuit
  setAtmosphere(mapId, night, ts) {
    const E = ENV[mapId] || ENV.prairie;
    this.envId = mapId;
    const el = E.el * DEG, az = E.az * DEG;
    this.sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const U = this.sky.material.uniforms;
    U.turbidity.value = E.turb; U.rayleigh.value = E.ray; U.mieCoefficient.value = E.mie; U.mieDirectionalG.value = 0.82;
    U.sunPosition.value.copy(this.sunDir);
    this.updateEnv(E);
    const k = Math.min(1, night * 1.15);
    this.nightK = k;
    this.nightU.uNight.value = k; this.nightU.uTime.value = ts;
    this.nightSky.visible = k > 0.01;
    this.scene.environmentIntensity = E.env * (1 - k * 0.6);
    // Soleil le jour, lune bleutée la nuit (même direction pour garder des ombres lisibles)
    this.sun.color.setHex(E.sun).lerp(MOON, k);
    this.sun.intensity = E.sunI * (1 - k) + 1.25 * k;
    this.hemi.color.setHex(E.hemi[0]).lerp(MOONH, k * 0.8);
    this.hemi.groundColor.setHex(E.hemi[1]).multiplyScalar(1 - k * 0.6);
    this.hemi.intensity = E.hemi[2] * (1 - k * 0.15);
    this.fogColor.setHex(E.fog).lerp(NIGHTFOG, k);
    this.scene.background = this.fogColor;
    const cx = this.camT.x, cz = this.camT.z;
    const D = 1800;
    this.sun.position.set(cx + this.sunDir.x * D, Math.max(500, this.sunDir.y * D), cz + this.sunDir.z * D);
    this.sun.target.position.set(cx, 0, cz);
    const R = Math.max(this.viewHX, this.viewHZ) + 260, sc = this.sun.shadow.camera;
    if (sc.right !== R) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.updateProjectionMatrix(); }
    this.sky.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.nightSky.position.copy(this.sky.position);
    if (!this.menuFog) { this.scene.fog.near = this.camDist * 0.95 / E.haze; this.scene.fog.far = this.camDist * 3.0 / E.haze; }
    this.grade.sat = E.grade[0] * (1 - k * 0.25); this.grade.con = E.grade[1];
    this.grade.exp = E.exp * (1 + k * 0.35);
    this.gradeE = E;
  }
  // Brouillard de la scène du menu (caméra rasante : on voit loin)
  setMenuFog(on, near, far) {
    this.menuFog = on;
    if (on) { this.scene.fog.near = near; this.scene.fog.far = far; }
  }
  render(fx) {
    if (this.contextLost) return;
    const r = this.renderer, P = this.post;
    if (!P) { r.toneMappingExposure = this.grade.exp; r.setRenderTarget(null); r.render(this.scene, this.camera); return; }
    r.setRenderTarget(P.sceneRT);
    r.render(this.scene, this.camera);
    let src = P.sceneRT;
    if (P.gtao) { P.gtao.render(r, P.rtA, P.sceneRT); src = P.rtA; }
    if (P.bloom) {
      // Le bloom compose sur sa source : on garantit une source non multi-échantillonnée
      if (src === P.sceneRT) { this.copyTo(P.sceneRT, P.rtA); src = P.rtA; }
      P.bloom.render(r, null, src);
    }
    const u = P.mat.uniforms, E = this.gradeE || ENV.prairie;
    u.tDiffuse.value = src.texture;
    u.tDepth.value = P.sceneRT.depthTexture; u.tNoise.value = this.noiseTex || null;
    u.uInvVP.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
    u.uCloud.value = this.noiseTex && !(fx && fx.menu) ? (E.cloud || 0) * (1 - (this.nightK || 0)) : 0;
    const tt = performance.now() / 1000; u.uCloudOff.value.set(tt * 0.0021, tt * 0.0009);
    u.uExposure.value = this.grade.exp;
    u.uSat.value = this.grade.sat; u.uCon.value = this.grade.con;
    u.uShadow.value.setHex(E.grade[2]); u.uHigh.value.setHex(E.grade[3]);
    u.uRed.value = fx ? fx.red : 0;
    u.uWarm.value = fx ? fx.warm : 0;
    u.uVignette.value = fx && fx.menu ? 0.34 : 0.22;
        r.setRenderTarget(null);
    P.quad.render(r);
  }
  copyTo(src, dst) {
    if (!this._copy) {
      this._copyMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', depthTest: false, depthWrite: false });
      this._copy = new FullScreenQuad(this._copyMat);
    }
    this._copyMat.uniforms.t.value = src.texture;
    this.renderer.setRenderTarget(dst);
    this._copy.render(this.renderer);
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
const MOON = new THREE.Color(0x9fb4ff), MOONH = new THREE.Color(0x5a6aa8), NIGHTFOG = new THREE.Color(0x0e1424), PV = new THREE.Vector3();
