// 摄像头手势魔法 - Three.js 3D 版
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GestureBrain, startCamera } from './hand.js';

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const TILE = 1.6;
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

// ---------- 渲染器 / 场景 ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.75;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
$('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x2c2238, 0.02);
const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 200);
const LOOK = new THREE.Vector3(0, 4.8, 0);

scene.add(new THREE.HemisphereLight(0xffb98a, 0x1a1630, 0.5));
const sun = new THREE.DirectionalLight(0xffa36b, 1.6);
sun.position.set(-14, 9, -10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 50 });
sun.shadow.bias = -0.0005;
scene.add(sun);

const fireLight = new THREE.PointLight(0xff7a2a, 0, 14, 1.4);
scene.add(fireLight);
const holeLight = new THREE.PointLight(0xa070ff, 0, 12, 1.4);
scene.add(holeLight);

// ---------- 后处理 ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const lensPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uRadius: { value: 0.1 }, uStrength: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uCenter; uniform float uRadius, uStrength, uAspect; varying vec2 vUv;
    void main(){
      vec2 d = vUv - uCenter; d.x *= uAspect; float r = length(d) + 1e-4;
      float k = uStrength * uRadius * uRadius;
      vec2 off = d / r * min(k / r, r * 0.95);
      off.x /= uAspect;
      vec4 c = texture2D(tDiffuse, vUv - off);
      float hole = smoothstep(uRadius * 0.32, uRadius * 0.4, r);
      c.rgb *= mix(1.0, hole, step(0.001, uStrength));
      float ring = exp(-pow((r - uRadius * 0.42) / (uRadius * 0.03), 2.0)) * uStrength;
      c.rgb += vec3(1.0, 0.75, 0.5) * ring * 1.5;
      gl_FragColor = c;
    }`,
});
composer.addPass(lensPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.75, 0.5, 0.88);
composer.addPass(bloom);
const afterimage = new AfterimagePass(0);
composer.addPass(afterimage);
const rewindPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uAmt: { value: 0 }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAmt, uTime; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5; float o = 0.012 * uAmt * length(d) * 2.0;
      vec3 c = vec3(texture2D(tDiffuse, vUv + d * o * 4.0).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - d * o * 4.0).b);
      float g = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 tint = vec3(g * 0.75, g * 0.95, g * 1.25);
      c = mix(c, tint, 0.8 * uAmt);
      c += 0.04 * uAmt * sin(vUv.y * 900.0 + uTime * 30.0);
      c *= 1.0 - uAmt * 0.6 * dot(d, d) * 2.5;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(rewindPass);
composer.addPass(new OutputPass());

// ---------- GPU 粒子 ----------
class GPUParticles {
  constructor(count, { color0, color1, color2, gravity, size, blending = THREE.AdditiveBlending, swirl = false }) {
    this.count = count; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.aStart = new Float32Array(count * 3); this.aVel = new Float32Array(count * 3);
    this.aBirth = new Float32Array(count).fill(-1e4); this.aLife = new Float32Array(count).fill(1); this.aSeed = new Float32Array(count);
    g.setAttribute('position', new THREE.BufferAttribute(this.aStart, 3));
    g.setAttribute('aVel', new THREE.BufferAttribute(this.aVel, 3));
    g.setAttribute('aBirth', new THREE.BufferAttribute(this.aBirth, 1));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.aLife, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.aSeed, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      uniforms: { uTime: { value: 0 }, uGravity: { value: gravity }, uSize: { value: size }, uScale: { value: window.innerHeight / 2 },
        uC0: { value: new THREE.Color(color0) }, uC1: { value: new THREE.Color(color1) }, uC2: { value: new THREE.Color(color2) },
        uCenter: { value: new THREE.Vector3() } },
      vertexShader: `uniform float uTime, uSize, uScale; uniform vec3 uGravity, uC0, uC1, uC2, uCenter;
        attribute vec3 aVel; attribute float aBirth, aLife, aSeed; varying vec3 vCol; varying float vA;
        void main(){
          float age = uTime - aBirth; float t = age / aLife;
          if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          vec3 p;
          ${swirl ? `
          vec3 rel = position - uCenter; float r0 = length(rel.xz) + 0.001; float a0 = atan(rel.z, rel.x);
          float r = r0 * pow(1.0 - t, 1.6);
          float a = a0 + aVel.x * age * (1.0 + 4.0 * t);
          p = uCenter + vec3(cos(a) * r, rel.y * (1.0 - t) * (1.0 - t), sin(a) * r);
          ` : `
          p = position + aVel * age + 0.5 * uGravity * age * age;
          p += vec3(sin(aSeed * 40.0 + age * 6.0), 0.0, cos(aSeed * 31.0 + age * 5.0)) * 0.25 * t;
          `}
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float grow = ${swirl ? '1.0' : 'mix(0.5, 2.0, t)'};
          gl_PointSize = uSize * grow * (0.6 + aSeed) * uScale / -mv.z;
          vCol = t < 0.3 ? mix(uC0, uC1, t / 0.3) : mix(uC1, uC2, (t - 0.3) / 0.7);
          vA = (1.0 - t) * smoothstep(0.0, 0.05, t);
        }`,
      fragmentShader: `varying vec3 vCol; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = pow(1.0 - d * 2.0, 1.6) * vA; gl_FragColor = vec4(vCol * a, a); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(pos, vel, life, time) {
    const i = this.i; this.i = (this.i + 1) % this.count;
    this.aStart.set([pos.x, pos.y, pos.z], i * 3); this.aVel.set([vel.x, vel.y, vel.z], i * 3);
    this.aBirth[i] = time; this.aLife[i] = life; this.aSeed[i] = Math.random();
    this.dirty = true;
  }
  update(time) {
    this.mat.uniforms.uTime.value = time;
    if (this.dirty) { for (const k of ['position', 'aVel', 'aBirth', 'aLife', 'aSeed']) this.points.geometry.attributes[k].needsUpdate = true; this.dirty = false; }
  }
  clear() { this.aBirth.fill(-1e4); this.dirty = true; }
}

const fireFx = new GPUParticles(7000, { color0: 0xfff2c0, color1: 0xff8a20, color2: 0x501008, gravity: new THREE.Vector3(0, 2.2, 0), size: 0.55 });
const sparkFx = new GPUParticles(3000, { color0: 0xe8f6ff, color1: 0x7cc8ff, color2: 0x203060, gravity: new THREE.Vector3(0, -6, 0), size: 0.12 });
const emberFx = new GPUParticles(2000, { color0: 0xffd080, color1: 0xff6020, color2: 0x200000, gravity: new THREE.Vector3(0, 0.8, 0), size: 0.1 });
const vortexFx = new GPUParticles(4000, { color0: 0xffffff, color1: 0xffb070, color2: 0x8040ff, gravity: new THREE.Vector3(), size: 0.09, swirl: true });

// ---------- 黑洞本体 ----------
const hole = { on: false, hand: false, keyUntil: 0, s: 0, pos: new THREE.Vector3(-3, 5, 2) };
const holeGroup = new THREE.Group();
const holeCore = new THREE.Mesh(new THREE.SphereGeometry(0.55, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
const diskMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uS: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform float uTime, uS; varying vec2 vUv;
    void main(){
      vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
      float band = smoothstep(0.32, 0.42, r) * (1.0 - smoothstep(0.75, 1.0, r));
      float swirl = 0.55 + 0.45 * sin(a * 6.0 + uTime * 5.0 - r * 18.0) * sin(a * 3.0 - uTime * 3.0 + r * 9.0);
      vec3 col = mix(vec3(1.0, 0.92, 0.75), vec3(0.6, 0.25, 1.0), smoothstep(0.4, 0.95, r));
      gl_FragColor = vec4(col * band * swirl * 2.2 * uS, 1.0);
    }`,
});
const disk = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), diskMat);
disk.rotation.x = -Math.PI / 2 + 0.35;
holeGroup.add(holeCore, disk);
holeGroup.visible = false;
scene.add(holeGroup);

// ---------- 素材加载 ----------
const loader = new GLTFLoader();
const cache = {};
async function model(path) {
  if (!cache[path]) cache[path] = loader.loadAsync('assets/' + path + '.glb').then(g => g.scene);
  const src = await cache[path];
  const m = src.clone(true);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return m;
}

// 窗户发光：Kenney 贴图里偏蓝的亮色块就是玻璃，夜里点亮成暖色
const winUniform = { value: 1.0 };
const timeUniform = { value: 0 };
function litWindows(root, strength = 1, extra) {
  root.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    const m = o.material;
    m.onBeforeCompile = sh => {
      sh.uniforms.uWin = winUniform; sh.uniforms.uWinK = { value: strength * rand(0.4, 1.0) };
      sh.uniforms.uTime = timeUniform;
      if (extra) Object.assign(sh.uniforms, extra.uniforms);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uWin, uWinK, uTime;\n${extra ? extra.decl : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 c = diffuseColor.rgb; float win = smoothstep(0.04, 0.16, c.b - c.r) * smoothstep(0.25, 0.5, c.b);
            totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * win * uWin * uWinK * 0.55 * (0.35 + 0.65 * step(0.45, fract(sin(dot(floor(vViewPosition.xy * 1.7), vec2(12.9898, 78.233))) * 43758.5453))); }
          ${extra ? extra.frag : ''}`);
      if (extra && extra.end) sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + extra.end);
    };
    m.customProgramCacheKey = () => 'win' + (extra ? extra.key : '');
  });
}

// 主角大楼：烧灼 + 切口发光
const burnUniform = { value: 0 };
const heroExtra = {
  key: 'hero', uniforms: { uBurn: burnUniform },
  decl: 'uniform float uBurn;',
  frag: `{ float n = fract(sin(dot(floor(vViewPosition.xy * 3.0), vec2(12.9898, 78.233))) * 43758.5453);
      diffuseColor.rgb *= 1.0 - 0.88 * uBurn;
      totalEmissiveRadiance *= 1.0 - uBurn * 0.9;
      totalEmissiveRadiance += vec3(1.0, 0.35, 0.05) * uBurn * step(0.82, n) * (0.6 + 0.4 * sin(uTime * 7.0 + n * 30.0)) * 2.0; }`,
  end: 'if (!gl_FrontFacing) gl_FragColor = vec4(1.4, 0.55, 0.18, 1.0);',
};

const hero = { whole: null, lowerMesh: null, upperPivot: null, height: 0, cut: false, plane: null, localPlane: null,
  v: new THREE.Vector3(), w: new THREE.Vector3(), t: 0, slide: new THREE.Vector3(), samples: [], captured: false };
const props = []; // 可被黑洞吸走的物体
let ready = false;

async function buildCity() {
  const hdr = await new RGBELoader().loadAsync('assets/hdri/sky_1k.hdr');
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr; scene.environment = hdr;
  scene.backgroundIntensity = 0.2; scene.environmentIntensity = 0.3; scene.backgroundBlurriness = 0.02;

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.01; ground.receiveShadow = true;
  scene.add(ground);

  const isRoad = k => ((k % 4) + 4) % 4 === 2;
  const tasks = [];
  const place = (path, x, z, ry = 0, s = TILE, y = 0) => tasks.push(model(path).then(m => { m.position.set(x, y, z); m.rotation.y = ry; m.scale.setScalar(s); scene.add(m); return m; }));
  const N = 5;
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
    const x = i * TILE, z = j * TILE;
    const ri = isRoad(i), rj = isRoad(j);
    if (ri && rj) place('roads/road-crossroad-line', x, z);
    else if (ri) place('roads/road-straight', x, z, 0);
    else if (rj) place('roads/road-straight', x, z, Math.PI / 2);
    else {
      place('roads/tile-low', x, z);
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1) {
        if (i || j) { if (Math.random() < 0.6) tasks.push(model(pick(['suburban/tree-large', 'suburban/tree-small'])).then(m => { m.position.set(x + rand(-0.3, 0.3), 0, z + rand(-0.3, 0.3)); m.scale.setScalar(TILE); scene.add(m); props.push({ obj: m }); return m; })); }
        continue;
      }
      // 面朝最近的路
      const ry = isRoad(i + 1) ? Math.PI / 2 : isRoad(i - 1) ? -Math.PI / 2 : isRoad(j + 1) ? 0 : Math.PI;
      const far = Math.max(Math.abs(i), Math.abs(j));
      const path = far >= 5 ? 'commercial/building-' + pick('fgab') : far >= 4 ? 'commercial/building-' + pick('abdh') : 'commercial/building-' + pick('ce');
      tasks.push(model(path).then(m => { m.position.set(x, 0, z); m.rotation.y = ry; m.scale.setScalar(TILE * 0.98); litWindows(m, 1); scene.add(m); return m; }));
    }
  }
  // 远景天际线
  for (let k = 0; k < 70; k++) {
    const a = rand(0, Math.PI * 2), r = rand(30, 58);
    tasks.push(model('commercial/low-detail-building-' + pick('abcd')).then(m => {
      m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); m.scale.set(TILE * 2.6, TILE * rand(2, 4.5), TILE * 2.6); m.rotation.y = rand(0, 6);
      m.traverse(o => { if (o.isMesh) o.castShadow = false; }); litWindows(m, 0.7); scene.add(m); return m;
    }));
  }
  for (let k = 0; k < 26; k++) {
    const a = rand(0, Math.PI * 2), r = rand(31, 40);
    tasks.push(model('commercial/building-skyscraper-' + pick('abcde')).then(m => {
      m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); m.scale.setScalar(TILE * rand(1.6, 2.4)); m.rotation.y = rand(0, 6);
      litWindows(m, 1); scene.add(m); return m;
    }));
  }
  // 路灯
  for (const k of [-6, -2, 2, 6]) for (let t = -N; t <= N; t += 2) {
    if (isRoad(t)) continue;
    for (const side of [-1, 1]) {
      const along = k * TILE + side * 0.62 * TILE, pos = t * TILE;
      for (const [x, z, ry] of [[along, pos, side > 0 ? -Math.PI / 2 : Math.PI / 2], [pos, along, side > 0 ? Math.PI : 0]]) {
        if (Math.random() < 0.5) continue;
        tasks.push(model('roads/light-curved').then(m => {
          m.position.set(x, 0, z); m.rotation.y = ry; m.scale.setScalar(TILE * 1.5);
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.2) }));
          bulb.position.set(0, 0.64, -0.18); m.add(bulb);
          scene.add(m); props.push({ obj: m }); return m;
        }));
      }
    }
  }
  // 车流
  const cars = ['sedan', 'taxi', 'police', 'suv', 'van', 'truck', 'hatchback-sports', 'ambulance'];
  for (const lane of [-2, 2]) for (let c = 0; c < 4; c++) for (const axis of ['x', 'z']) {
    const dir = c % 2 ? 1 : -1;
    tasks.push(model('cars/' + pick(cars)).then(m => {
      m.scale.setScalar(TILE * 0.17); scene.add(m);
      props.push({ obj: m, drive: { axis, lane: lane * TILE + dir * 0.2 * TILE, dir, s: rand(-11, 11), speed: rand(1.2, 2.2) } });
      return m;
    }));
  }

  // 主角大楼
  const heroSrc = await model('commercial/building-skyscraper-d');
  heroSrc.scale.setScalar(TILE * 1.25);
  litWindows(heroSrc, 1.2, heroExtra);
  heroSrc.traverse(o => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
  hero.whole = heroSrc;
  scene.add(heroSrc);
  const box = new THREE.Box3().setFromObject(heroSrc);
  hero.height = box.max.y; hero.half = Math.max(box.max.x, box.max.z);
  place('roads/tile-low', 0, 0);

  await Promise.all(tasks);
  scene.traverse(o => { if (o.isMesh && o.material && o.material.map) o.material.map.anisotropy = 4; });
  for (const p of props) p.home = { pos: p.obj.position.clone(), quat: p.obj.quaternion.clone(), scale: p.obj.scale.clone() };
  ready = true;
  history.length = 0;
}

// ---------- 切楼 ----------
const raycaster = new THREE.Raycaster();
function screenRay(x, y) {
  raycaster.setFromCamera(new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1), camera);
  return raycaster.ray;
}
function heroFacingPlane() {
  const n = new THREE.Vector3().subVectors(camera.position, LOOK); n.y = 0; n.normalize();
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(0, 0, 0));
}

function cloneWithClip(plane) {
  const m = hero.whole.clone(true);
  m.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.onBeforeCompile = hero.whole.children.length ? findMat(hero.whole).onBeforeCompile : o.material.onBeforeCompile; o.material.customProgramCacheKey = () => 'winhero'; o.material.clippingPlanes = [plane]; o.material.clipShadows = true; } });
  return m;
}
function findMat(root) { let mat = null; root.traverse(o => { if (o.isMesh && !mat) mat = o.material; }); return mat; }

function doCut(p1s, p2s) {
  if (!ready || rewinding) return;
  const fp = heroFacingPlane();
  const P1 = new THREE.Vector3(), P2 = new THREE.Vector3();
  if (!screenRay(p1s.x, p1s.y).intersectPlane(fp, P1) || !screenRay(p2s.x, p2s.y).intersectPlane(fp, P2)) return;
  const viewDir = new THREE.Vector3(); camera.getWorldDirection(viewDir);
  const n = new THREE.Vector3().subVectors(P2, P1).cross(viewDir).normalize();
  if (n.y < 0) n.negate();
  if (n.y < 0.35) { n.y = 0.35; n.normalize(); } // 太陡的切口改缓一点，保证能滑落
  const mid = P1.clone().add(P2).multiplyScalar(0.5);
  const yAt = new THREE.Plane().setFromNormalAndCoplanarPoint(n, mid);
  // 让切口落在大楼中段
  const yc = -(yAt.constant) / n.y; const yClamped = THREE.MathUtils.clamp(yc, hero.height * 0.3, hero.height * 0.75);
  const cutPoint = new THREE.Vector3(0, yClamped, 0);
  slashFx(P1, P2, cutPoint, n);
  if (hero.cut) return;
  const upperPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, cutPoint);
  const lowerPlane = upperPlane.clone().negate();
  hero.localPlane = upperPlane.clone();
  hero.lowerMesh = cloneWithClip(lowerPlane);
  const upper = cloneWithClip(upperPlane.clone());
  hero.upperMaterialsPlane = [];
  upper.traverse(o => { if (o.isMesh) hero.upperMaterialsPlane.push(o.material.clippingPlanes[0]); });
  // 上半截绕自身中心转动
  const center = new THREE.Vector3(0, (yClamped + hero.height) / 2, 0);
  const pivot = new THREE.Group(); pivot.position.copy(center);
  upper.position.sub(center);
  pivot.add(upper);
  hero.upperPivot = pivot;
  pivot.updateMatrixWorld(true);
  hero.localPlane = upperPlane.clone().applyMatrix4(pivot.matrixWorld.clone().invert());
  scene.add(hero.lowerMesh, pivot);
  hero.whole.visible = false;
  hero.cut = true; hero.t = 0; hero.captured = false;
  const g = new THREE.Vector3(0, -1, 0);
  hero.slide.copy(g).addScaledVector(n, -g.dot(n)).normalize();
  hero.v.set(0, 0, 0);
  hero.w.copy(new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), hero.slide).normalize().multiplyScalar(0.9));
  // 上半截碰地检测点：楼顶四角 + 切面四角（局部坐标，相对 pivot）
  const h = hero.half;
  hero.samples = [];
  for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
    hero.samples.push(new THREE.Vector3(x, hero.height, z).sub(center));
    const y = (upperPlane.constant + n.x * x + n.z * z) / -n.y;
    hero.samples.push(new THREE.Vector3(x, y, z).sub(center));
  }
}

function uncut() {
  if (!hero.cut) return;
  scene.remove(hero.lowerMesh, hero.upperPivot);
  hero.whole.visible = true; hero.cut = false;
}

function slashFx(P1, P2, cutPoint, n) {
  shake = 0.35; lastCut = performance.now();
  const dir = new THREE.Vector3().subVectors(P2, P1);
  for (let i = 0; i < 400; i++) {
    const p = P1.clone().addScaledVector(dir, rand(-0.2, 1.2));
    p.y = cutPoint.y + (p.x * n.x + p.z * n.z) / -n.y * 0 + rand(-0.1, 0.1);
    p.x = THREE.MathUtils.clamp(p.x, -hero.half * 1.4, hero.half * 1.4); p.z = THREE.MathUtils.clamp(p.z, -hero.half * 1.4, hero.half * 1.4);
    sparkFx.emit(p, new THREE.Vector3(rand(-4, 4), rand(-1, 5), rand(-4, 4)), rand(0.5, 1.4), clock);
  }
  slashLine.visible = true; slashT = 0;
  slashLine.position.copy(P1.clone().add(P2).multiplyScalar(0.5));
  slashLine.position.y = cutPoint.y;
  slashLine.lookAt(slashLine.position.clone().add(dir));
  slashLine.scale.set(1, 1, dir.length() * 1.6 + 6);
}
const slashLine = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 6, 9), transparent: true }));
slashLine.visible = false; scene.add(slashLine);
let slashT = 0;

// ---------- 状态 ----------
let rewindRate = 40, rewindAcc = 0, lastSnap = 0, clock = 0, shake = 0, lastCut = -1e9, rewinding = false, rewindT = 0;
const fire = { hand: false, keyUntil: 0, src: new THREE.Vector3(), on: false };
let fireScreen = { x: 0, y: 0 };
const history = [];
let landmarks = null, handPointer = null, trail = null, gestureText = '等待中';

const game = {
  get W() { return window.innerWidth; }, get H() { return window.innerHeight; },
  get fireOn() { return fire.on; },
  setGestureText(t) { gestureText = t; },
  setHandPointer(p) { handPointer = p; },
  setTrail(t) { trail = t; },
  setLandmarks(lm) { landmarks = lm; },
  setFire(on, x, y) { fire.hand = on; if (on) fireScreen = { x, y }; },
  setBlackHole(on, x, y) { hole.hand = on; if (on) holeScreen = { x, y }; },
  cut: (a, b) => doCut(a, b),
  rewind() { if (!rewinding && history.length > 2) { rewindRate = Math.max(40, history.length / 2.2); rewinding = true; rewindT = 0; fire.keyUntil = 0; hole.keyUntil = 0; } },
};
let holeScreen = { x: window.innerWidth * 0.3, y: window.innerHeight * 0.35 };

function holeWorldFromScreen(s) {
  const ray = screenRay(s.x, s.y);
  const n = new THREE.Vector3().subVectors(camera.position, LOOK); n.y = 0; n.normalize();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, n.clone().multiplyScalar(2.5));
  const p = new THREE.Vector3();
  if (!ray.intersectPlane(plane, p)) p.copy(ray.at(8, new THREE.Vector3()));
  p.y = THREE.MathUtils.clamp(p.y, 2.2, 10);
  return p;
}

// 历史：记录所有动态物体的变换，用于时间倒流
function snapshot() {
  const s = { burn: burnUniform.value, cut: hero.cut, props: props.map(p => [p.obj.position.clone(), p.obj.quaternion.clone(), p.obj.scale.x, p.drive ? p.drive.s : 0, !!p.captured, p.obj.visible]) };
  if (hero.cut) s.hero = { pos: hero.upperPivot.position.clone(), quat: hero.upperPivot.quaternion.clone(), v: hero.v.clone(), w: hero.w.clone(), t: hero.t, captured: hero.captured, scale: hero.upperPivot.scale.x };
  return s;
}
function restore(s) {
  burnUniform.value = s.burn;
  if (!s.cut) uncut();
  else if (hero.cut && s.hero) { hero.upperPivot.position.copy(s.hero.pos); hero.upperPivot.quaternion.copy(s.hero.quat); hero.upperPivot.scale.setScalar(s.hero.scale); hero.v.copy(s.hero.v); hero.w.copy(s.hero.w); hero.t = s.hero.t; hero.captured = s.hero.captured; }
  s.props.forEach((d, i) => { const p = props[i]; if (!p) return; p.obj.position.copy(d[0]); p.obj.quaternion.copy(d[1]); p.obj.scale.setScalar(d[2]); if (p.drive) p.drive.s = d[3]; p.captured = d[4]; p.obj.visible = d[5]; });
}

// ---------- 主循环 ----------
const fx = $('fx2d'), fctx = fx.getContext('2d');
let last = performance.now(), camAngle = 0.6;
let fpsAcc = 0, fpsN = 0, fpsShown = 0, quality = 2, lowStreak = 0;
const QUALITY = ['低', '中', '高'];
function applyQuality() {
  const pr = [0.6, 0.85, Math.min(window.devicePixelRatio, 1.5)][quality];
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  renderer.shadowMap.enabled = quality > 0;
  bloom.resolution.set(window.innerWidth * (quality === 2 ? 1 : 0.5), window.innerHeight * (quality === 2 ? 1 : 0.5));
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
}

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  clock += dt; timeUniform.value = clock;
  // 帧率与自动降级
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) {
    fpsShown = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0;
    if (ready && fpsShown < 40 && quality > 0 && !window.__noAutoDegrade) { if (++lowStreak >= 2) { quality--; lowStreak = 0; applyQuality(); } } else lowStreak = 0;
    $('hud-perf').textContent = ready ? `帧率 ${fpsShown} · 画质 ${QUALITY[quality]}` : '加载场景中…';
    window.__fps = fpsShown; window.__quality = QUALITY[quality];
  }

  // 镜头缓慢环绕
  camAngle += dt * 0.06;
  const camR = 25;
  camera.position.set(Math.cos(camAngle) * camR, 8 + Math.sin(clock * 0.2) * 0.4, Math.sin(camAngle) * camR);
  camera.lookAt(LOOK);
  if (shake > 0.002) { camera.position.x += rand(-shake, shake); camera.position.y += rand(-shake, shake); shake *= 0.9; }

  if (ready) update(dt, now);
  fireFx.update(clock); sparkFx.update(clock); emberFx.update(clock); vortexFx.update(clock);
  composer.render();
  draw2d(now);
}

function update(dt, now) {
  fire.on = !rewinding && (fire.hand || now < fire.keyUntil);
  hole.on = !rewinding && (hole.hand || now < hole.keyUntil);
  hole.s += ((hole.on ? 1 : 0) - hole.s) * Math.min(1, dt * 3);

  if (rewinding) {
    rewindT += dt;
    rewindAcc += dt * rewindRate; let step = Math.floor(rewindAcc); rewindAcc -= step;
    let s;
    for (let i = 0; i < step && history.length > 1; i++) s = history.pop();
    if (s) restore(s);
    if (history.length <= 1) { if (history.length) restore(history.pop()); rewinding = false; }
  } else {
    // 车流
    for (const p of props) {
      if (!p.drive || p.captured) continue;
      const d = p.drive; d.s += d.dir * d.speed * dt; if (d.s > 9) d.s = -9; if (d.s < -9) d.s = 9;
      if (d.axis === 'x') { p.obj.position.set(d.s, 0.05, d.lane); p.obj.rotation.set(0, d.dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0); }
      else { p.obj.position.set(d.lane, 0.05, d.s); p.obj.rotation.set(0, d.dir > 0 ? 0 : Math.PI, 0); }
    }
    // 火焰
    if (fire.on) {
      const ray = screenRay(fireScreen.x, fireScreen.y);
      const target = new THREE.Vector3(0, hero.height * 0.55, 0);
      const dist = ray.origin.distanceTo(target);
      fire.src.copy(ray.at(dist * 0.42, new THREE.Vector3()));
      const dir = target.clone().sub(fire.src).normalize();
      for (let i = 0; i < 90; i++) {
        const v = dir.clone().multiplyScalar(rand(7, 11)).add(new THREE.Vector3(rand(-1.3, 1.3), rand(-1.3, 1.3), rand(-1.3, 1.3)));
        fireFx.emit(fire.src.clone().add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.1, 0.1), rand(-0.1, 0.1))), v, rand(0.5, 0.95), clock);
      }
      burnUniform.value = Math.min(1, burnUniform.value + dt * 0.45);
      fireLight.position.copy(fire.src).lerp(target, 0.75);
      fireLight.intensity = 60 + Math.random() * 30;
      shake = Math.max(shake, 0.04);
    } else fireLight.intensity *= 0.85;
    if (burnUniform.value > 0.2) for (let i = 0; i < 6 * burnUniform.value; i++) {
      const p = new THREE.Vector3(rand(-1, 1) * hero.half, rand(0.3, 0.95) * hero.height, rand(-1, 1) * hero.half);
      if (hero.cut && p.y > hero.height * 0.5) continue;
      fireFx.emit(p, new THREE.Vector3(rand(-0.3, 0.3), rand(0.5, 1.5), rand(-0.3, 0.3)), rand(0.4, 0.8), clock);
      if (Math.random() < 0.3) emberFx.emit(p, new THREE.Vector3(rand(-1, 1), rand(1, 3), rand(-1, 1)), rand(1, 2.5), clock);
    }

    // 黑洞
    holeGroup.visible = hole.s > 0.01;
    if (hole.on) hole.pos.lerp(holeWorldFromScreen(holeScreen), 0.15);
    holeGroup.position.copy(hole.pos); holeGroup.scale.setScalar(Math.max(0.001, hole.s));
    disk.rotation.z += dt * 2.5; diskMat.uniforms.uS.value = hole.s; diskMat.uniforms.uTime.value = clock;
    vortexFx.mat.uniforms.uCenter.value.copy(hole.pos);
    holeLight.position.copy(hole.pos); holeLight.intensity = hole.s * 40;
    if (hole.s > 0.05) {
      shake = Math.max(shake, 0.03 * hole.s);
      for (let i = 0; i < 40 * hole.s; i++) {
        const a = rand(0, Math.PI * 2), r = rand(2, 5);
        vortexFx.emit(new THREE.Vector3(hole.pos.x + Math.cos(a) * r, hole.pos.y + rand(-0.6, 0.6), hole.pos.z + Math.sin(a) * r), new THREE.Vector3(rand(1.5, 3), 0, 0), rand(1.2, 2.2), clock);
      }
      const pullObj = (obj, state, k) => {
        const d = hole.pos.clone().sub(obj.position); const dist = d.length();
        if (dist > 14 && !state.captured) return;
        state.captured = true;
        const tangent = new THREE.Vector3(-d.z, 0, d.x).normalize();
        obj.position.addScaledVector(d.normalize(), dt * k * (2 + 10 / (dist + 0.5)) * hole.s);
        obj.position.addScaledVector(tangent, dt * k * 3 * hole.s);
        obj.rotateX(dt * 3); obj.rotateZ(dt * 2);
        if (dist < 1.2) obj.scale.multiplyScalar(0.9);
        if (obj.scale.x < 0.01) obj.visible = false;
      };
      if (hole.on) {
        for (const p of props) if (p.obj.visible) pullObj(p.obj, p, 1);
        if (hero.cut) pullObj(hero.upperPivot, hero, 0.35);
      }
    }

    // 上半截滑落 / 倾倒
    if (hero.cut && !hero.captured) {
      hero.t += dt;
      const pv = hero.upperPivot;
      if (hero.t < 0.5) hero.v.addScaledVector(hero.slide, 7 * dt);
      else { hero.v.y -= 9.8 * dt; pv.rotateOnWorldAxis(hero.w.clone().normalize(), hero.w.length() * dt); }
      pv.position.addScaledVector(hero.v, dt);
      pv.updateMatrixWorld(true);
      let minY = 1e9;
      for (const s of hero.samples) minY = Math.min(minY, s.clone().applyMatrix4(pv.matrixWorld).y);
      if (minY < 0) {
        pv.position.y -= minY;
        if (hero.v.y < -2) { shake = Math.max(shake, 0.25); for (let i = 0; i < 120; i++) sparkFx.emit(new THREE.Vector3(pv.position.x + rand(-2, 2), 0.1, pv.position.z + rand(-2, 2)), new THREE.Vector3(rand(-3, 3), rand(1, 4), rand(-3, 3)), rand(0.4, 1), clock); }
        hero.v.y *= -0.15; hero.v.x *= 0.6; hero.v.z *= 0.6; hero.w.multiplyScalar(0.6);
      }
    }
    if (clock - lastSnap >= 1 / 30) { lastSnap = clock; history.push(snapshot()); if (history.length > 600) history.shift(); }
  }
  if (hero.cut) {
    hero.upperPivot.updateMatrixWorld(true);
    for (const pl of hero.upperMaterialsPlane) pl.copy(hero.localPlane).applyMatrix4(hero.upperPivot.matrixWorld);
  }
  if (slashLine.visible) { slashT += dt; slashLine.material.opacity = Math.max(0, 1 - slashT * 2.5); slashLine.scale.x = slashLine.scale.y = 1 + slashT * 4; if (slashT > 0.4) slashLine.visible = false; }

  // 后处理参数
  const sp = hole.pos.clone().project(camera);
  lensPass.uniforms.uCenter.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
  lensPass.uniforms.uAspect.value = window.innerWidth / window.innerHeight;
  lensPass.uniforms.uRadius.value = 1.6 / camera.position.distanceTo(hole.pos);
  lensPass.uniforms.uStrength.value = sp.z < 1 ? hole.s : 0;
  const ra = rewinding ? 1 : Math.max(0, rewindPass.uniforms.uAmt.value - dt * 2);
  rewindPass.uniforms.uAmt.value = ra; rewindPass.uniforms.uTime.value = clock;
  afterimage.uniforms.damp.value = ra * 0.88;

  // HUD
  let spell = '无';
  if (rewinding) spell = '时间倒流';
  else if (hole.on) spell = '黑洞吞噬';
  else if (fire.on) spell = '烈焰冲击';
  else if (now - lastCut < 1000) spell = '空间斩';
  if ($('hud-spell').textContent !== spell) $('hud-spell').textContent = spell;
  if ($('hud-gesture').textContent !== gestureText) $('hud-gesture').textContent = gestureText;
}

// 屏幕叠加：发光手部骨架、指尖轨迹、倒流表盘
function draw2d(now) {
  const W = window.innerWidth, H = window.innerHeight;
  if (fx.width !== W || fx.height !== H) { fx.width = W; fx.height = H; }
  fctx.clearRect(0, 0, W, H);
  if (landmarks) {
    const P = landmarks.map(p => ({ x: (1 - p.x) * W, y: p.y * H }));
    fctx.save();
    fctx.shadowColor = 'rgba(90,200,255,1)'; fctx.shadowBlur = 18;
    fctx.strokeStyle = 'rgba(150,225,255,0.85)'; fctx.lineWidth = 4; fctx.lineCap = 'round';
    for (const [a, b] of BONES) { fctx.beginPath(); fctx.moveTo(P[a].x, P[a].y); fctx.lineTo(P[b].x, P[b].y); fctx.stroke(); }
    for (let i = 0; i < P.length; i++) { fctx.fillStyle = [4, 8, 12, 16, 20].includes(i) ? '#ffe0a0' : '#ffffff'; fctx.beginPath(); fctx.arc(P[i].x, P[i].y, 5, 0, Math.PI * 2); fctx.fill(); }
    fctx.restore();
  }
  if (trail && trail.length > 1) {
    fctx.save(); fctx.shadowColor = 'rgba(120,220,255,1)'; fctx.shadowBlur = 14;
    fctx.strokeStyle = 'rgba(140,225,255,0.9)'; fctx.lineWidth = 4;
    fctx.beginPath(); trail.forEach((p, i) => i ? fctx.lineTo(p.x, p.y) : fctx.moveTo(p.x, p.y)); fctx.stroke(); fctx.restore();
  }
  if (rewinding) {
    fctx.save(); fctx.translate(W / 2, H / 2); fctx.rotate(-now / 160);
    fctx.strokeStyle = 'rgba(170,215,255,0.7)'; fctx.lineWidth = 3; fctx.shadowColor = 'rgba(120,190,255,1)'; fctx.shadowBlur = 20;
    for (let i = 0; i < 12; i++) { fctx.rotate(Math.PI / 6); fctx.beginPath(); fctx.moveTo(0, -130); fctx.lineTo(0, -150); fctx.stroke(); }
    fctx.beginPath(); fctx.arc(0, 0, 160, 0, Math.PI * 2); fctx.stroke();
    fctx.rotate(now / 60); fctx.beginPath(); fctx.moveTo(0, 0); fctx.lineTo(0, -110); fctx.stroke();
    fctx.restore();
    fctx.fillStyle = 'rgba(210,235,255,0.92)'; fctx.font = 'bold 46px "PingFang SC", sans-serif'; fctx.textAlign = 'center';
    fctx.fillText('时 间 倒 流', W / 2, H / 2 + 230);
  }
}

// ---------- 键盘 / 鼠标模拟 ----------
let mouse = null, dragStart = null;
const stageEl = $('stage');
stageEl.addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; });
stageEl.addEventListener('mousedown', e => { dragStart = { x: e.clientX, y: e.clientY }; });
stageEl.addEventListener('mouseup', e => {
  if (dragStart && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 60) { doCut(dragStart, { x: e.clientX, y: e.clientY }); gestureText = '鼠标拖拽'; }
  dragStart = null;
});
window.addEventListener('keydown', e => {
  const now = performance.now(), W = window.innerWidth, H = window.innerHeight;
  const hs = new THREE.Vector3(0, hero.height * 0.55, 0).project(camera);
  const hx = (hs.x * 0.5 + 0.5) * W, hy = (-hs.y * 0.5 + 0.5) * H;
  if (e.key === '1') { const tilt = rand(-0.12, 0.12) * H; doCut({ x: hx - W * 0.3, y: hy - tilt }, { x: hx + W * 0.3, y: hy + tilt }); gestureText = '按键 1：模拟横挥'; }
  else if (e.key === '2') { fireScreen = mouse || { x: W * 0.15, y: H * 0.62 }; fire.keyUntil = now + 2000; gestureText = '按键 2：模拟推掌'; }
  else if (e.key === '3') { holeScreen = mouse || { x: W * 0.3, y: H * 0.32 }; hole.keyUntil = now + 3500; gestureText = '按键 3：模拟握拳'; }
  else if (e.key === '4') { game.rewind(); gestureText = '按键 4：模拟画圈'; }
  else if (e.key === 'r' || e.key === 'R') { resetAll(); gestureText = '已重置'; }
});
function resetAll() {
  uncut(); burnUniform.value = 0; fireFx.clear(); sparkFx.clear(); emberFx.clear(); vortexFx.clear();
  for (const p of props) { p.obj.position.copy(p.home.pos); p.obj.quaternion.copy(p.home.quat); p.obj.scale.copy(p.home.scale); p.obj.visible = true; p.captured = false; }
  history.length = 0;
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight);
  for (const f of [fireFx, sparkFx, emberFx, vortexFx]) f.mat.uniforms.uScale.value = window.innerHeight / 2;
});

// ---------- 启动 ----------
function toast(msg, ms = 6000) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
buildCity().catch(err => { console.error(err); toast('场景素材加载失败：' + err.message, 0); });
requestAnimationFrame(tick);
window.__game = game;
window.__state = () => ({ ready, cut: hero.cut, burn: burnUniform.value, rewinding, history: history.length, captured: props.filter(p => p.captured).length });

$('btn-mouse').addEventListener('click', () => {
  $('start').classList.add('hidden');
  $('hud-mode').textContent = '鼠标演示模式：按 1-4 触发法术';
  gestureText = '键盘 / 鼠标';
});
$('btn-cam').addEventListener('click', async () => {
  $('start').classList.add('hidden');
  $('hud-mode').textContent = '正在打开摄像头…';
  const brain = new GestureBrain(game);
  try {
    $('cam-box').classList.remove('hidden');
    await startCamera({ video: $('cam'), overlay: $('cam-overlay'), onLandmarks: (lm, now) => brain.update(lm, now), onStatus: s => { if (s) $('hud-mode').textContent = s; } });
    $('hud-mode').textContent = '摄像头模式（按键 1-4 仍可用）';
  } catch (err) {
    console.warn('摄像头不可用，切换到鼠标模式：', err);
    $('cam-box').classList.add('hidden');
    $('hud-mode').textContent = '鼠标演示模式：按 1-4 触发法术';
    gestureText = '键盘 / 鼠标';
    toast(`${err.message || '摄像头不可用'}，已切换到鼠标演示模式：按 1-4 触发法术，拖拽鼠标可斩切。`);
  }
});
