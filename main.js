// First-person walk through the building. Everything heavy (model, baked light, collision maps) comes from
// dental_clinic/web_export.py; this file only loads it, moves the camera and blends day light with lamp light.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const A = './assets/';
const $ = id => document.getElementById(id);
const meta = await (await fetch(A + 'meta.json')).json();
const { stair: ST, levels: LV, fh: FH, map: MAP } = meta;
const NAMES = ['Ground floor · Parking', '2nd floor · Dental clinic', '3rd floor · Dental supplier office', '4th floor · Storage, AC plant, event space'];

// tuning: how strongly each baked light shows, and what "night" leaves of the daylight
const K_DAY = 1.0, K_LAMP = 0.5, NIGHT = new THREE.Color(0.012, 0.018, 0.035), WALK = 1.25, RUN = 2.6, RADIUS = 0.2;

// Phones have a fraction of a laptop's graphics memory: smaller textures, no relief maps, one floor of furniture at a time.
// A Quest headset's browser gets the phone budget too (one floor of furniture, small textures), but keeps antialiasing.
const QUEST = /OculusBrowser|Quest/i.test(navigator.userAgent);
const PHONE = matchMedia('(pointer: coarse)').matches || QUEST;
const renderer = new THREE.WebGLRenderer({ antialias: !PHONE || QUEST, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, PHONE ? 1.25 : 1.5));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, 1, 0.05, 600);      // the video's 20 mm lens at 16:9
camera.rotation.order = 'YXZ';
// The camera hangs in a rig. On a screen the rig stays at the origin; in VR the headset moves the camera inside the rig
// (real walking) and the thumbstick moves and turns the rig itself.
const rig = new THREE.Group();
rig.add(camera); scene.add(rig);
const fade = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12),       // darkens the view when the head goes into a wall
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false }));
fade.renderOrder = 999; fade.visible = false; camera.add(fade);

// ── light state: day 0..1 and lamps 0..1, eased; every material reads these shared uniforms ──
const light = { day: 1, lamp: 1, dayT: 1, lampT: 1 };
const uDay = { value: new THREE.Color() }, uLamp = { value: new THREE.Color() };
const glow = [], items = [], floorOf = Object.fromEntries(meta.floors.map((k, i) => [k, i]));

const texLoader = new THREE.TextureLoader();
const lmTex = {};
function dataTex(name) {                           // a light map: plain numbers, no mip levels; one texture per file, shared by its materials
  if (lmTex[name]) return lmTex[name];
  const t = lmTex[name] = new THREE.Texture();
  t.flipY = false; t.channel = 1; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  fetch(A + name).then(r => r.blob())
    .then(b => createImageBitmap(b, PHONE ? { resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high' } : {}))
    .then(im => { t.image = im; t.needsUpdate = true; envDirty = true; });
  return t;
}
const LM_CHUNK = THREE.ShaderChunk.lights_fragment_maps
  .replace('vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
    'vec3 lampTexel = texture2D( lampMap, vLightMapUv ).rgb;\n vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapTexel.rgb * uDayK + lampTexel * lampTexel * uLampK;')
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');
const PROBE_CHUNK = THREE.ShaderChunk.lights_fragment_maps
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );',
    'float upN = inverseTransformDirection( geometryNormal, viewMatrix ).y;\n iblIrradiance += mix( uSide, uTop, clamp( upN, 0.0, 1.0 ) ) * mix( 0.6, 1.0, clamp( upN + 1.0, 0.0, 1.0 ) );');

function fixedMaterial(m, group) {                 // walls, floors, ceilings: light comes from the two baked maps
  m = m.clone();
  const r = meta.lm[group];
  m.lightMap = dataTex(`lm_${group}_day.webp`);
  const lamp = dataTex(`lm_${group}_lamp.webp`);
  const kd = { value: new THREE.Color() }, kl = { value: new THREE.Color() };
  m.userData.sync = () => { kd.value.copy(uDay.value).multiplyScalar(r.day * Math.PI); kl.value.copy(uLamp.value).multiplyScalar(r.lamp * Math.PI); };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { lampMap: { value: lamp }, uDayK: kd, uLampK: kl });
    s.fragmentShader = 'uniform sampler2D lampMap;\nuniform vec3 uDayK;\nuniform vec3 uLampK;\n' + s.fragmentShader.replace('#include <lights_fragment_maps>', LM_CHUNK);
  };
  m.customProgramCacheKey = () => 'fixed';
  return m;
}
function itemMaterial(m, o) {                      // furniture: the light measured above and beside the piece
  m = m.clone();
  const top = { value: new THREE.Color() }, side = { value: new THREE.Color() };
  const [d, l] = [o.userData.pd || [.3, .3, .3, .2, .2, .2], o.userData.pl || [0, 0, 0, 0, 0, 0]];
  const mixTo = (u, i) => u.value.setRGB(
    (d[i] * uDay.value.r + l[i] * uLamp.value.r) * Math.PI, (d[i + 1] * uDay.value.g + l[i + 1] * uLamp.value.g) * Math.PI, (d[i + 2] * uDay.value.b + l[i + 2] * uLamp.value.b) * Math.PI);
  m.userData.sync = () => { mixTo(top, 0); mixTo(side, 3); };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uTop: top, uSide: side });
    s.fragmentShader = 'uniform vec3 uTop;\nuniform vec3 uSide;\n' + s.fragmentShader.replace('#include <lights_fragment_maps>', PROBE_CHUNK);
  };
  m.customProgramCacheKey = () => 'item';
  return m;
}
const synced = [];
function prepare(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    let n = o; while (n && !n.userData.kind) n = n.parent;          // a multi-material mesh arrives as a group of parts
    const kind = n ? n.userData.kind : 'sign', src = n || o;
    const one = m => {
      if (PHONE && m.map && m.map.image instanceof HTMLImageElement && m.map.image.width > 512) {      // older Safari: shrink here
        const c = document.createElement('canvas'); c.width = c.height = 512;
        c.getContext('2d').drawImage(m.map.image, 0, 0, 512, 512); m.map.image = c; m.map.needsUpdate = true;
      }
      if (m.transparent && m.map) { m.transparent = false; m.alphaTest = 0.45; m.side = THREE.DoubleSide; }     // leaves
      if (kind === 'fixed') m = fixedMaterial(m, src.userData.lm);
      else if (kind === 'item') m = itemMaterial(m, src);
      else m = m.clone();
      if (m.transparent) m.depthWrite = false;
      if (m.userData.sync) synced.push(m);
      if (m.emissiveIntensity > 0 && /led|sign|lamp/.test(m.name)) glow.push([m, m.emissiveIntensity]);
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
    o.frustumCulled = true;
    if (kind === 'item' && !items.includes(src)) items.push(src);
  });
}

// ── collision: one bitmap per floor (white = something between 0.25 and 1.9 m), stairs by formula ──
const grids = {};
async function loadGrid(k) {
  const img = await createImageBitmap(await (await fetch(`${A}col_${k}.png`)).blob());
  const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data, a = new Uint8Array(img.width * img.height);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4] > 127 ? 1 : 0;
  grids[k] = a;
}
const cell = MAP.size / MAP.px;
function solid(f, x, s) {                          // plan coordinates: x east, s south
  const j = Math.floor((x - MAP.x0) / cell), i = Math.floor((-s - MAP.y0) / cell);
  if (i < 0 || j < 0 || i >= MAP.px || j >= MAP.px) return true;
  if (x >= ST.x0 - 0.06 && x <= ST.xe && s >= ST.nf[0] && s <= ST.sf[1]) return false;      // the stair well is handled in tryMove
  return grids[meta.floors[f]][(MAP.px - 1 - i) * MAP.px + j] === 1;
}
function blocked(f, x, s) {
  if (solid(f, x, s)) return true;
  // the whole disk, not only its rim: walls are drawn as two 1-2 px face lines with a gap between, which a rim-only check can straddle
  for (let a = 0; a < 8; a++) for (let r = 0.04; r <= RADIUS + 1e-6; r += 0.04)
    if (solid(f, x + Math.cos(a * Math.PI / 4) * r, s + Math.sin(a * Math.PI / 4) * r)) return true;
  return false;
}
const ZL = ST.riser * (ST.n + 1), MID = (ST.nf[1] + ST.sf[0]) / 2;
const me = { x: meta.start.x, s: meta.start.s, f: 0, well: false, base: 0, yaw: meta.start.yaw, pitch: 0, z: LV[0] + meta.eye };
function stairHeight(x, s) {                       // height above the lower floor, inside the stair well
  if (x >= ST.xl) return ZL;
  const t = (s > MID ? x - ST.x0 : ST.xl - x) / ST.run * ST.riser + ST.riser * 0.6;
  return s > MID ? Math.min(t, ZL) : Math.min(ZL + t, FH);
}
function tryMove(x, s) {
  const r = RADIUS + 0.03;
  if (me.well) {
    if (x < ST.x0) {                               // stepping off: south flight ends on the lower floor, north on the upper
      const f = me.s > MID ? me.base : me.base + 1;
      if (blocked(f, x, s)) return false;
      me.well = false; me.f = f;
    } else {
      if (x > ST.xe - r || s < ST.nf[0] + r || s > ST.sf[1] - r) return false;
      if (x < ST.xl && Math.abs(s - MID) < 0.05 + r) return false;          // the glass between the two flights
      if (x < ST.xl && me.x < ST.xl && (s > MID) !== (me.s > MID)) return false;
    }
  } else if (x >= ST.x0 && me.x < ST.x0 && s > ST.nf[0] && s < ST.sf[1]) {
    const south = s > MID;
    if (south ? me.f >= LV.length - 1 : me.f < 1) return false;                         // no stair up from the top floor, none down from the ground
    if (s < ST.nf[0] + r || s > ST.sf[1] - r || Math.abs(s - MID) < 0.05 + r) return false;
    me.well = true; me.base = south ? me.f : me.f - 1;
  } else if (blocked(me.f, x, s)) return false;
  me.x = x; me.s = s;
  return true;
}
function teleport(f) { Object.assign(me, { x: meta.spawn.x, s: meta.spawn.s, f, well: false, yaw: Math.PI / 2, pitch: 0 }); me.z = LV[f] + meta.eye; envDirty = true; }

// ── controls ──
const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  const d = /^Digit(\d)$/.exec(e.code)?.[1];
  if (d >= 1 && d <= LV.length) teleport(d - 1);
  if (e.code === 'KeyN') setDay(light.dayT < 0.5); if (e.code === 'KeyL') setLamps(light.lampT < 0.5);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const canvas = renderer.domElement;
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  me.yaw -= e.movementX * 0.0022;
  me.pitch = Math.max(-1.3, Math.min(1.3, me.pitch - e.movementY * 0.0022));
});
document.addEventListener('pointerlockchange', () => { $('start').style.display = document.pointerLockElement === canvas ? 'none' : 'flex'; });
canvas.addEventListener('click', () => { if (!PHONE) canvas.requestPointerLock(); });
$('start').addEventListener('click', () => { if ($('go').disabled) return; if (PHONE) $('start').style.display = 'none'; else canvas.requestPointerLock(); });
// touch: left half of the screen is a walking stick, right half turns the head
const stick = { id: null, x0: 0, y0: 0, fx: 0, fy: 0 }, look = { id: null, x: 0, y: 0 };
canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth / 2 && stick.id === null) Object.assign(stick, { id: t.identifier, x0: t.clientX, y0: t.clientY, fx: 0, fy: 0 });
    else if (look.id === null) Object.assign(look, { id: t.identifier, x: t.clientX, y: t.clientY });
  }
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === stick.id) { stick.fx = Math.max(-1, Math.min(1, (t.clientX - stick.x0) / 55)); stick.fy = Math.max(-1, Math.min(1, (stick.y0 - t.clientY) / 55)); }
    if (t.identifier === look.id) {
      me.yaw -= (t.clientX - look.x) * 0.005; me.pitch = Math.max(-1.3, Math.min(1.3, me.pitch - (t.clientY - look.y) * 0.005));
      look.x = t.clientX; look.y = t.clientY;
    }
  }
}, { passive: false });
const lift = e => { for (const t of e.changedTouches) { if (t.identifier === stick.id) Object.assign(stick, { id: null, fx: 0, fy: 0 }); if (t.identifier === look.id) look.id = null; } };
canvas.addEventListener('touchend', lift); canvas.addEventListener('touchcancel', lift);
if (PHONE) $('keys').innerHTML = 'Left thumb: drag to walk · right thumb: drag to look around · buttons at the top change floor, day / night and lights';
function setDay(on) { light.dayT = on ? 1 : 0; $('bDay').textContent = on ? 'Day' : 'Night'; $('bDay').classList.toggle('on', on); }
function setLamps(on) { light.lampT = on ? 1 : 0; $('bLights').textContent = on ? 'Lights on' : 'Lights off'; $('bLights').classList.toggle('on', on); }
$('bDay').onclick = () => setDay(light.dayT < 0.5);
$('bLights').onclick = () => setLamps(light.lampT < 0.5);
meta.floors.forEach((k, i) => { $('b' + k).onclick = () => teleport(i); });
$('bCredits').onclick = () => { const c = $('credits'); c.style.display = c.style.display === 'block' ? 'none' : 'block'; };
$('credits').innerHTML = '<b>3D models</b><br>' + meta.credits.map(c => `${c.title} — ${c.author} (${c.licence})`).join('<br>') +
  '<br><br>Textures, plants, sky: Poly Haven (CC0). Built with three.js (MIT).';
setDay(true); setLamps(true);

// ── sky and reflections ──
const sky = texLoader.load(A + 'sky.jpg');
sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
scene.background = sky;
const cubeRT = new THREE.WebGLCubeRenderTarget(PHONE ? 128 : 256, { type: THREE.HalfFloatType });
const cubeCam = new THREE.CubeCamera(0.1, 300, cubeRT);
const pmrem = new THREE.PMREMGenerator(renderer);
let envDirty = true, envAt = new THREE.Vector3(1e9, 0, 0), envRT = null;
function updateEnv() {                             // reflections show the room the visitor is standing in
  camera.getWorldPosition(cubeCam.position);
  const tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  cubeCam.update(renderer, scene);
  renderer.toneMapping = tm;
  const next = pmrem.fromCubemap(cubeRT.texture);
  scene.environment = next.texture;
  if (envRT) envRT.dispose();
  envRT = next; envAt.copy(cubeCam.position); envDirty = false;
}

// ── exposure follows what the visitor sees, like an eye: a daylit room with the lamps off is still readable ──
const meterRT = new THREE.WebGLRenderTarget(32, 18, { type: THREE.FloatType }), meterBuf = new Float32Array(32 * 18 * 4);
const KEY = 0.3, EXPO = [0.75, 9.0];
let exposureT = 1, tick = 0, canMeter = renderer.extensions.has('EXT_color_buffer_float');
function meter() {
  if (!canMeter) return;                           // without float targets the exposure simply stays fixed
  renderer.setRenderTarget(meterRT); renderer.render(scene, camera); renderer.setRenderTarget(null);
  renderer.readRenderTargetPixels(meterRT, 0, 0, 32, 18, meterBuf);
  let sum = 0;
  for (let i = 0; i < meterBuf.length; i += 4) sum += Math.log(0.2126 * meterBuf[i] + 0.7152 * meterBuf[i + 1] + 0.0722 * meterBuf[i + 2] + 1e-3);
  light.seen = Math.exp(sum / (32 * 18));
  if (!isFinite(light.seen)) { canMeter = false; return; }
  exposureT = Math.min(EXPO[1], Math.max(EXPO[0], KEY / light.seen));
}

function syncLight() {
  uDay.value.setScalar(K_DAY * light.day).lerp(NIGHT, 1 - light.day);
  uLamp.value.setRGB(K_LAMP * light.lamp, K_LAMP * light.lamp, K_LAMP * light.lamp);
  for (const m of synced) m.userData.sync();
  for (const [m, e] of glow) m.emissiveIntensity = e * light.lamp;
  scene.backgroundIntensity = 0.03 + 0.97 * light.day;
}

// ── load ──
const draco = new DRACOLoader().setDecoderPath('./vendor/addons/libs/draco/gltf/');
const loader = new GLTFLoader().setDRACOLoader(draco);
loader.register(p => {                            // phones: colour textures only, decoded straight to 512 px
  if (PHONE) for (const m of p.json.materials) { delete m.normalTexture; delete m.occlusionTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; }
  if (PHONE && p.textureLoader.isImageBitmapLoader) p.textureLoader.setOptions({ premultiplyAlpha: 'none', resizeWidth: 512, resizeHeight: 512, resizeQuality: 'medium' });
  return { name: 'phone_textures' };
});
const gltf = await new Promise((res, rej) => loader.load(A + 'building.glb', res,
  e => { if (e.total) $('go').textContent = `Loading… ${Math.round(e.loaded / e.total * 100)}%`; }, rej))
  .catch(e => { $('go').textContent = 'Could not load: ' + (e.message || e); throw e; });
prepare(gltf.scene);
scene.add(gltf.scene);
await Promise.all(meta.floors.map(loadGrid));
syncLight();
$('go').disabled = false; $('go').textContent = PHONE ? 'Tap to walk' : 'Click to walk';
// ── VR (Meta Quest and other WebXR headsets) ──
// Real steps move the visitor one to one; the walker follows the head through the same collision maps and stairs, so
// walls and floors behave as on a screen. Walking into a wall cannot be stopped, so the view fades to black instead.
// Left stick walks further than the room allows, right stick snap-turns 30°, A / B floor up / down, X lights, Y day / night.
const vr = { init: false, armed: true, btn: {}, bounds: null };
const hp = new THREE.Vector3(), hd = new THREE.Vector3();
function headPose() {                              // head position in the building, and its heading
  camera.updateMatrixWorld(true); camera.getWorldPosition(hp); camera.getWorldDirection(hd);
  return Math.atan2(-hd.x, -hd.z);
}
function rotateRig(a, px, pz) {                    // turn the rig by a about the vertical through (px, pz)
  const dx = rig.position.x - px, dz = rig.position.z - pz, c = Math.cos(a), s = Math.sin(a);
  rig.position.x = px + dx * c + dz * s; rig.position.z = pz - dx * s + dz * c; rig.rotation.y += a;
}
function floorUnder() { return me.well ? LV[me.base] + stairHeight(me.x, me.s) : LV[me.f]; }
function placeHead() {                             // put the head where the walker stands, facing its heading
  rotateRig(me.yaw - headPose(), hp.x, hp.z); headPose();
  rig.position.x += me.x - hp.x; rig.position.z += me.s - hp.z; rig.position.y = floorUnder();
}
function inPoly(P, x, z) {                         // point in the guardian polygon (even-odd)
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if ((P[i].z > z) !== (P[j].z > z) && x < (P[j].x - P[i].x) * (z - P[i].z) / (P[j].z - P[i].z) + P[i].x) c = !c;
  return c;
}
function fitRoom() {                               // turn and shift the building so the room the walker is in lies over the guardian's play area
  const P = vr.bounds, r = P && !me.well && meta.rects.find(r => floorOf[r.f] === me.f && me.x >= r.x0 && me.x <= r.x1 && me.s >= r.s0 && me.s <= r.s1);
  if (!r) return false;
  const px = P.reduce((a, p) => a + p.x, 0) / P.length, pz = P.reduce((a, p) => a + p.z, 0) / P.length;
  const cx = (r.x0 + r.x1) / 2, cs = (r.s0 + r.s1) / 2;
  const hy = headPose() - rig.rotation.y, h = rig.worldToLocal(hp.clone());          // the head in play-area coordinates
  let phi = 0, area = Infinity;                    // the play area's own square: the turn of its smallest bounding box, 1° steps
  for (let d = 0; d < 90; d++) {
    const q = d * Math.PI / 180, c = Math.cos(q), s = Math.sin(q);
    const u = P.map(p => p.x * c + p.z * s), v = P.map(p => p.z * c - p.x * s);
    const A = (Math.max(...u) - Math.min(...u)) * (Math.max(...v) - Math.min(...v));
    if (A < area) { area = A; phi = q; }
  }
  let best = null;
  for (let k = 0; k < 4; k++) {                    // square to the room's walls: of the four turns keep the one that puts the most of the room inside
    const a = phi + k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const ox = cx - (px * c + pz * s), oz = cs - (-px * s + pz * c);                 // rig position that puts the play-area centre on the room centre
    const hx = ox + h.x * c + h.z * s, hs = oz - h.x * s + h.z * c;
    if (blocked(me.f, hx, hs)) continue;           // the head must land where the walker can stand
    let n = 0;
    for (let x = r.x0 + 0.1; x < r.x1; x += 0.2) for (let z = r.s0 + 0.1; z < r.s1; z += 0.2)
      if (inPoly(P, px + (x - cx) * c - (z - cs) * s, pz + (x - cx) * s + (z - cs) * c)) n++;
    const d = Math.abs(Math.atan2(Math.sin(hy + a - me.yaw), Math.cos(hy + a - me.yaw)));
    const score = n * (1 - 0.02 * d / Math.PI);    // ties go to the turn closest to the walker's heading
    if (!best || score > best.score) best = { score, a, ox, oz, hx, hs };
  }
  if (!best) return false;
  rig.rotation.y = best.a; rig.position.set(best.ox, floorUnder(), best.oz);
  me.x = best.hx; me.s = best.hs; me.yaw = headPose();
  return true;
}
function vrInput() {                               // thumbsticks and face buttons of both controllers (xr-standard mapping)
  const s = renderer.xr.getSession(), inp = { lx: 0, ly: 0, rx: 0 };
  for (const src of s ? s.inputSources : []) {
    const g = src.gamepad; if (!g) continue;
    const ax = g.axes, x = ax.length >= 4 ? ax[2] : ax[0] || 0, y = ax.length >= 4 ? ax[3] : ax[1] || 0, b = i => !!g.buttons[i]?.pressed;
    if (src.handedness === 'left') Object.assign(inp, { lx: x, ly: y, X: b(4), Y: b(5) });
    else Object.assign(inp, { rx: x, A: b(4), B: b(5), R: b(3) });
  }
  return inp;
}
function vrStep(dt, inp) {
  if (vr.init) {                                   // the headset's pose reaches the camera during the first VR render: place on the next frame
    if (--vr.init > 0) return;
    fitRoom() || placeHead();
  }
  let yaw = headPose();
  for (let i = 0; i < 60; i++) {                   // real walking: the walker follows the head in 5 cm steps until a wall stops it
    const d = Math.hypot(hp.x - me.x, hp.z - me.s);
    if (d < 0.005) break;
    const k = Math.min(0.05, d) / d;
    if (!tryMove(me.x + (hp.x - me.x) * k, me.s + (hp.z - me.s) * k)) break;
  }
  const push = Math.hypot(inp.lx, inp.ly);
  if (push > 0.15) {                               // the left stick carries the whole play area along
    const fwd = -inp.ly, side = inp.lx, v = WALK * dt * Math.min(1, push) / push;
    const dx = (-Math.sin(yaw) * fwd + Math.cos(yaw) * side) * v, ds = (-Math.cos(yaw) * fwd - Math.sin(yaw) * side) * v;
    const bx = me.x, bs = me.s;
    if (!tryMove(me.x + dx, me.s + ds)) { if (!tryMove(me.x + dx, me.s)) tryMove(me.x, me.s + ds); }
    rig.position.x += me.x - bx; rig.position.z += me.s - bs;
  }
  if (Math.abs(inp.rx) > 0.7 && vr.armed) { rotateRig(-Math.sign(inp.rx) * Math.PI / 6, hp.x, hp.z); vr.armed = false; }
  if (Math.abs(inp.rx) < 0.3) vr.armed = true;
  const edge = k => { const e = !!inp[k] && !vr.btn[k]; vr.btn[k] = !!inp[k]; return e; };
  const up = edge('A'), down = edge('B'), lamps = edge('X'), day = edge('Y'), refit = edge('R');
  if (up || down) { const f = me.well ? me.base : me.f; teleport(Math.max(0, Math.min(LV.length - 1, f + (up ? 1 : -1)))); fitRoom() || placeHead(); }
  if (refit) fitRoom();                            // right stick press: lay the room you are in over the play area again
  if (lamps) setLamps(light.lampT < 0.5);
  if (day) setDay(light.dayT < 0.5);
  rig.position.y += (floorUnder() - rig.position.y) * Math.min(1, dt * 10);
  yaw = headPose(); me.yaw = yaw;
  const off = Math.hypot(hp.x - me.x, hp.z - me.s);          // how far the head has gone where the walker could not follow
  fade.material.opacity = Math.max(0, Math.min(1, (off - 0.08) / 0.25)); fade.visible = fade.material.opacity > 0.01;
}
function vrEnd() {                                 // back to the screen: keep the place and the heading
  rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); fade.visible = false; me.pitch = 0;
  me.z = floorUnder() + meta.eye; envDirty = true; resize();
}
if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) {
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');           // the headset's own floor: real height and real steps
  const b = document.createElement('button'), sep = document.createElement('span');
  b.id = 'bVR'; b.className = 'on'; b.textContent = 'Enter VR'; sep.className = 'sep';
  $('bar').prepend(b, sep);
  b.onclick = async () => {
    if (renderer.xr.isPresenting) { renderer.xr.getSession().end(); return; }
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    s.addEventListener('end', vrEnd);
    // the guardian: a page can read the play area the headset shares, not draw or change it; without one, fall back to the plain floor
    const bf = await s.requestReferenceSpace('bounded-floor').catch(() => null);
    vr.bounds = bf && bf.boundsGeometry?.length > 2 ? [...bf.boundsGeometry].map(p => ({ x: p.x, z: p.z })) : null;
    renderer.xr.setReferenceSpaceType(vr.bounds ? 'bounded-floor' : 'local-floor');
    await renderer.xr.setSession(s);
    vr.init = 2; $('start').style.display = 'none';
  };
  $('keys').innerHTML = 'Press <b>Enter VR</b> (top right), then walk for real. Left stick: walk further · right stick: turn · ' +
    'A / B: floor up / down · X: lights · Y: day / night. The room you are in is laid over your guardian play area; press the right stick ' +
    'to do it again for the room you have reached. Stay inside your play area; the view goes dark if you walk into a wall.';
}
window.walk = { me, light, teleport, tryMove, blocked, setDay, setLamps, renderer, scene, camera, rig, vrStep, headPose, fade, vr, placeHead, fitRoom };    // for testing from the console

function resize() { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 78 : 54; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

function outdoors() { return me.f === 0 && !me.well && (me.x < 0 || me.x > 12 || me.s < 0 || me.s > 27.45 || (me.x > 7 && me.s > 13.5)); }
let last = performance.now(), shown = '';
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const inVR = renderer.xr.isPresenting;
  if (inVR) vrStep(dt, vrInput());
  else {
  const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + stick.fy;
  const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + stick.fx;
  if (Math.hypot(fwd, side) > 0.08) {
    const push = Math.hypot(fwd, side), fast = keys.has('ShiftLeft') || keys.has('ShiftRight') || (stick.id !== null && push > 0.98);
    const v = (fast && !PHONE ? RUN : WALK * (PHONE ? 1.3 : 1)) * dt * Math.min(1, push) / push;
    const dx = (-Math.sin(me.yaw) * fwd + Math.cos(me.yaw) * side) * v, ds = (-Math.cos(me.yaw) * fwd - Math.sin(me.yaw) * side) * v;
    if (!tryMove(me.x + dx, me.s + ds)) { if (!tryMove(me.x + dx, me.s)) tryMove(me.x, me.s + ds); }      // slide along walls
  }
  const target = (me.well ? LV[me.base] + stairHeight(me.x, me.s) : LV[me.f]) + meta.eye;
  me.z += (target - me.z) * Math.min(1, dt * 10);
  camera.position.set(me.x, me.z, me.s);
  camera.rotation.set(me.pitch, me.yaw, 0);
  }

  const moving = Math.abs(light.day - light.dayT) + Math.abs(light.lamp - light.lampT) > 1e-3;
  if (moving) {
    light.day += Math.sign(light.dayT - light.day) * Math.min(Math.abs(light.dayT - light.day), dt / 1.2);
    light.lamp += Math.sign(light.lampT - light.lamp) * Math.min(Math.abs(light.lampT - light.lamp), dt / 0.5);
    syncLight(); envDirty = true;
  }
  const out = outdoors(), all = out && !PHONE, near = me.well ? [me.base, me.base + 1] : [me.f];
  for (const o of items) { const f = o.userData.floor; o.visible = all || f === 'out' || near.includes(floorOf[f]); }
  if (inVR ? envDirty && !moving : (envDirty && !moving) || camera.position.distanceTo(envAt) > 5) updateEnv();      // in VR only on a floor change: a refresh stutters
  if (!inVR && tick++ % (PHONE ? 30 : 12) === 0) meter();
  renderer.toneMappingExposure += (exposureT - renderer.toneMappingExposure) * Math.min(1, dt * 4);
  renderer.render(scene, camera);

  const fl = me.well ? (stairHeight(me.x, me.s) > FH / 2 ? me.base + 1 : me.base) : me.f;
  let best = meta.rects.find(r => floorOf[r.f] === fl && me.x >= r.x0 && me.x <= r.x1 && me.s >= r.s0 && me.s <= r.s1), bd = 5;
  if (!best) for (const r of meta.rooms) if (floorOf[r.f] === fl) { const d = (r.x - me.x) ** 2 + (r.s - me.s) ** 2; if (d < bd) { bd = d; best = r; } }
  const text = (me.well ? 'STAIRS' : out ? 'OUTSIDE' : best ? `${best.label} ${best.area}` : '') + '|' + NAMES[fl];
  if (text !== shown) { shown = text; [$('room').textContent, $('floor').textContent] = text.split('|'); }
});
