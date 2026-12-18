/* Iron Skies - single-player WWII dogfight.
 * 6-DOF flight through a model-inversion instructor, eleven period fighters,
 * per-barrel armament with historical rates of fire and ammunition, a live
 * first-person cockpit for every airframe, and an opposing pilot that flies
 * the same instructor. */
import * as THREE from 'three';
import {
  PLANES, PLANE_ORDER, NATIONS, NATION_ORDER, GUNS,
  planesOf, tuneFor, powerHp, opponentOrder,
} from './df-data.js';
import { createFlight } from './df-flight.js';
import { createModels } from './df-models.js';
import { createWorldKit } from './df-world.js';
import { createCockpit } from './df-cockpit.js';
import { createAI } from './df-ai.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const FWD = new THREE.Vector3(0, 0, -1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const Fl = createFlight(THREE);
const { aimPlaneAlong, stepFlight, newBody, wrapPi } = Fl;
const models = createModels(THREE);
const { SFX, buildWorld, makePools, emitSmoke, updateSmokes, burstSparks, updateSparks } = createWorldKit(THREE);
const AI = createAI(THREE);

const WORLD = { sea: 0, ceiling: 5200, convergence: 250 };
const CAM = {
  back: 13.6, up: 3.7, fov: 60, stab: 1.0, stabRate: 11,
  cockpitFov: 74, cursorR: 0.20, mouseGain: 1.3, dead: 0.018,
  // World pass uses a near plane of 1 m (the chase camera sits 13.6 m behind
  // the aircraft) which gives clean 24-bit depth out to 70 km. The cockpit is
  // drawn in a second pass after a depth clear, over 0.035..80 m, so both
  // passes keep full precision without a logarithmic depth buffer.
  nearWorld: 1.0, farWorld: 70000, cockpitNear: 0.035, cockpitFar: 80,
  // the view trails the nose by this much (s): the sight then settles onto the
  // pointer circle at a steady turn (lag angle = turn rate * viewLag), so the
  // pointer stays the place the aircraft is aiming at
  viewLag: 0.36,
};
const RIVALS = {
  p51d: 'bf109g6', p47d: 'fw190a8', bf109g6: 'p51d', bf109u4: 'p47d', fw190a8: 'p51d',
  spitfire: 'bf109g6', tempest: 'fw190a8', yak3: 'bf109g6', yak9t: 'fw190a8',
  a6m5: 'p51d', ki84: 'p47d',
};

/* ================================================================ renderer */
const app = $('app');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true, powerPreference: 'high-performance',
    stencil: false, logarithmicDepthBuffer: false,
  });
} catch (e) {
  $('fatal').style.display = 'flex';
  throw e;
}
app.appendChild(renderer.domElement);

// Adaptive resolution: the scene always starts at the full device pixel ratio
// (capped at 2x) and only trades resolution for smoothness if frames actually
// miss the 60 Hz budget; it climbs back toward native when there is headroom.
// No geometry, effects or draw distance are ever dropped.
const RES = {
  max: Math.min(window.devicePixelRatio || 1, 2),
  scale: 1, min: 0.5, auto: true,
  windowStart: 0, sum: 0, frames: 0, minMs: Infinity, bad: 0, good: 0, stepT: -1e9, changes: 0,
};
function applyResolution() {
  const s = clamp(RES.scale, RES.min, 1);
  renderer.setPixelRatio(RES.max * s);
  renderer.setSize(innerWidth, innerHeight);
}
applyResolution();

function tuneResolution(rawDt, now) {
  if (!RES.auto || rawDt <= 0 || rawDt > 0.25) return;
  const ms = rawDt * 1000;
  if (!RES.windowStart) { RES.windowStart = now; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity; }
  RES.sum += ms; RES.frames++;
  if (ms < RES.minMs) RES.minMs = ms;
  if (now - RES.windowStart < 700) return;
  const avg = RES.sum / RES.frames;
  RES.sum = 0; RES.frames = 0; RES.minMs = Infinity; RES.windowStart = now;
  if (now - RES.stepT < 1400) return;
  // 60 fps (16.7 ms) is the pacing target on every panel, so 60 fps on a
  // 120 Hz screen is never treated as a slow frame that would force the
  // resolution down. The window's fastest frame is not used as the target:
  // when the GPU itself is the bottleneck every frame is slow, and treating
  // that gap as the refresh period would strand the game at 30 fps instead of
  // trading resolution for smoothness.
  const ratio = avg / 16.7;
  if (ratio > 1.16) {
    RES.good = 0;
    RES.bad++;
    if (RES.bad >= 2 && RES.scale > RES.min + 1e-3) {
      RES.scale = Math.max(RES.min, RES.scale - (ratio > 1.55 ? 0.14 : 0.08));
      RES.stepT = now; RES.bad = 0; RES.changes++;
      RES.windowStart = now + 350; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity;
      applyResolution();
    }
  } else if (ratio < 1.06) {
    RES.bad = 0;
    RES.good++;
    if (RES.scale < 1 - 1e-3 && RES.good >= 3) {
      RES.scale = Math.min(1, RES.scale + 0.05);
      RES.stepT = now; RES.good = 1; RES.changes++;
      RES.windowStart = now + 350; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity;
      applyResolution();
    }
  } else {
    RES.bad = Math.max(0, RES.bad - 1); RES.good = 0;
  }
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9db4c8);
scene.fog = new THREE.Fog(0xbac8d1, 6000, 32000);

const camera = new THREE.PerspectiveCamera(CAM.fov, innerWidth / innerHeight, CAM.nearWorld, CAM.farWorld);
camera.position.set(24, 1408, -2978);

const SUN_DIR = new THREE.Vector3(0.45, 0.38, 0.8).normalize();
const sun = new THREE.DirectionalLight(0xffe2b8, 2.1);
sun.position.copy(SUN_DIR).multiplyScalar(10000);
sun.layers.enable(1);
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xc6d7e4, 0x2c3138, 0.8);
hemi.layers.enable(1);
scene.add(hemi);
{
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,246,224,1)');
  grad.addColorStop(0.16, 'rgba(255,228,174,0.95)');
  grad.addColorStop(0.45, 'rgba(255,204,136,0.3)');
  grad.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  }));
  sprite.position.copy(SUN_DIR).multiplyScalar(26000);
  sprite.scale.setScalar(3400);
  scene.add(sprite);
}

const world = buildWorld(scene);
const pools = makePools(scene);

/* ================================================================== state */
const game = {
  phase: 'brief', paused: false, view: 'chase', mode: 'squad',
  selected: 'p51d', enemy: 'bf109g6', nation: 'us',
  time: 0, briefT: 0, deathT: 0, deathAngle: 0, endAt: 0, endShown: false,
  rounds: 0, hits: 0, taken: 0, dmgTaken: 0, kills: 0, allyKills: 0, enemyKills: 0,
  hitT: -9, hitKillT: -9, hitMag: 0, hitHeavy: false, hitKill: false,
  shake: 0, vig: 0, kick: 0, feed: [], focus: null, hudTarget: null,
  win: false, why: '', opening: '', openingLabel: '',
  snapCam: true, lastStall: -9, lastTick: -9, lastTakenSfx: -9, lastWarn: -9, lastHotSfx: -9,
  botShots: 0, bag: [], traceHits: null, lastFrame: 0, frames: 0,
};
const SQUAD = { allies: 3, enemies: 8 };
const ALLY_NAMES = ['Blue Two', 'Blue Three', 'Blue Four'];

const keys = Object.create(null);
const aim = { x: 0, y: 0 };
const aimSm = { x: 0, y: 0 };
const mouse = { fire: false };

// pointer travel radius in screen pixels: the circle edge is the aim ray at
// tan(aimAngle) off the view axis, so the projected aim point lands exactly
// under the circle at the pointer position in both chase and cockpit views
const gateRadius = () => {
  const fov = game.view === 'cockpit' && game.phase === 'fly' ? CAM.cockpitFov : CAM.fov;
  const aimA = (player && player.tune && player.tune.fcs) ? player.tune.fcs.pursuit.aimAngle : 0.24;
  return Math.max(36, (innerHeight / 2) * Math.tan(aimA) / Math.tan(fov * Math.PI / 360));
};
function recenterAim() {
  aim.x = 0; aim.y = 0; aimSm.x = 0; aimSm.y = 0;
  // view snaps back behind the nose so the sight returns to the centre
  _noseFwd.set(0, 0, -1).applyQuaternion(player.quat);
  player.viewFwd.copy(_noseFwd);
  game.snapCam = true;
}

/* ================================================================ entities */
function makeGunState(T) {
  const barrels = [], rows = [];
  for (const g of T.guns) {
    const per = g.ammo / g.count;
    const row = { g, barrels: [], ammo: g.ammo, max: g.ammo, label: gunLabel(g) };
    for (let i = 0; i < g.count; i++) {
      const b = { g, x: g.x[i] || 0, y: g.y || 0, ammo: per, max: per, cd: 0, row };
      barrels.push(b); row.barrels.push(b);
    }
    rows.push(row);
  }
  return { barrels, rows, heat: 0, overheated: false, heatWarned: false, ammo: T.ammo, total: T.ammo, rounds: 0 };
}
function gunLabel(g) {
  if (g.id === 'm2_50') return '.50 CAL';
  if (g.id === 'type97') return '7.7MM';
  if (g.cal === 13) return '13MM';
  return g.cal.toFixed(g.cal % 1 ? 1 : 0) + 'MM';
}
function syncGunRows(rt) {
  for (const row of rt.rows) {
    let a = 0;
    for (const b of row.barrels) a += b.ammo;
    row.ammo = Math.max(0, Math.floor(a + 1e-6));
  }
  rt.ammo = rt.rows.reduce((s, r) => s + r.ammo, 0);
}

function makeEntity(spec, isBot, team, label) {
  const T = tuneFor(spec);
  return Object.assign(newBody(), {
    isBot, team: team || (isBot ? 'enemy' : 'ally'), label: label || spec.pilot,
    spec, tune: T, mesh: null, cockpit: null, slot: 0,
    dead: false, gone: false, splashed: false, dyingT: 0,
    hull: T.hull, hullMax: T.hull, hullFrac: 1,
    propSpin: Math.random() * 6, smokeT: 0, eye: [0, 0.7, 0.05],
    rt: makeGunState(T), pilot: null, fire: false,
  });
}

const player = makeEntity(PLANES[game.selected], false, 'ally', 'You');
const enemyPool = [], allyPool = [];
for (let i = 0; i < SQUAD.enemies; i++) {
  const e = makeEntity(PLANES[game.enemy], true, 'enemy', PLANES[game.enemy].pilot);
  e.slot = i; enemyPool.push(e);
}
for (let i = 0; i < SQUAD.allies; i++) {
  const e = makeEntity(PLANES[game.selected], true, 'ally', ALLY_NAMES[i]);
  e.slot = i; allyPool.push(e);
}
let enemies = [enemyPool[0]], allies = [], bot = enemyPool[0];
function setActiveSquad() {
  enemies = game.mode === 'squad' ? enemyPool.slice(0, SQUAD.enemies) : enemyPool.slice(0, 1);
  allies = game.mode === 'squad' ? allyPool.slice(0, SQUAD.allies) : [];
  bot = enemies[0];
  for (const e of enemyPool) e.active = enemies.includes(e);
  for (const e of allyPool) e.active = allies.includes(e);
  game.hudTarget = null; game.focus = null;
}
const allPlanes = () => [player, ...allies, ...enemies];
const planeAlive = (e) => !!e && !e.dead && !e.gone && e.hull > 0;
setActiveSquad();

function disposeMesh(mesh) {
  if (!mesh) return;
  if (mesh.parent) mesh.parent.remove(mesh);
  mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
}
function setEntityMesh(e, spec) {
  if (e.mesh) disposeMesh(e.mesh);
  e.spec = spec;
  e.tune = tuneFor(spec);
  const m = models.build(spec.id);
  e.mesh = m;
  e.eye = (m.userData.eye || [0, 0.7, 0.05]).slice();
  scene.add(m);
  m.position.copy(e.pos);
  m.quaternion.copy(e.quat);
  return m;
}
function setCockpit(spec, T) {
  if (player.cockpit) {
    scene.remove(player.cockpit.group);
    player.cockpit.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.map && o.material === player.cockpit.reticleMat) o.material.map.dispose();
    });
    player.cockpit = null;
  }
  const cp = createCockpit(THREE, spec, T);
  cp.group.visible = false;
  scene.add(cp.group);
  player.cockpit = cp;
}

/* ================================================================== input */
function requestLock() {
  const el = renderer.domElement;
  if (document.pointerLockElement === el) return;
  try {
    const p = el.requestPointerLock();
    if (p && p.catch) p.catch(() => { game.lockFallback = true; });
  } catch { game.lockFallback = true; }
}
document.addEventListener('pointerlockerror', () => {
  game.lockFallback = true;
  document.body.classList.toggle('locked', game.phase === 'fly' && !game.paused);
});
function pauseGame() {
  if (game.phase !== 'fly' || game.paused) return;
  game.paused = true;
  mouse.fire = false;
  for (const k in keys) keys[k] = false;
  $('paused').classList.remove('hidden');
  document.body.classList.remove('locked');
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
}
function resumeGame() {
  if (game.phase !== 'fly' || !game.paused) return;
  game.paused = false;
  $('paused').classList.add('hidden');
  last = performance.now();
  SFX.ensure();
  requestLock();
}
function toggleView() {
  if (game.phase !== 'fly') return;
  game.view = game.view === 'chase' ? 'cockpit' : 'chase';
  game.snapCam = true;
  document.body.classList.toggle('cockpit-view', game.view === 'cockpit');
  last = performance.now();
}

addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Enter' && document.activeElement && document.activeElement.tagName === 'SELECT') return;
  if (e.code === 'KeyM' && game.phase !== 'brief') {
    SFX.ensure();
    SFX.setMuted(!SFX.muted);
  }
  if (e.code === 'KeyP' && game.phase === 'fly') {
    if (game.paused) resumeGame(); else pauseGame();
  }
  if (e.code === 'KeyC' && game.phase === 'fly' && !game.paused) toggleView();
  if (e.code === 'KeyR' && game.phase === 'fly' && !game.paused) recenterAim();
  if (e.code === 'Enter') {
    e.preventDefault();
    if (game.phase === 'brief') startGame();
    else if (game.phase === 'over' && game.endShown) startGame();
    else if (game.paused) resumeGame();
  }
  if (e.code === 'KeyB' && game.phase === 'over' && game.endShown) enterBrief();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

renderer.domElement.addEventListener('mousedown', (e) => {
  if (game.phase === 'fly' && game.paused) { resumeGame(); return; }
  if (game.phase !== 'fly' || game.paused) return;
  const locked = document.pointerLockElement === renderer.domElement || game.lockFallback;
  if (!locked) { requestLock(); return; }
  if (document.pointerLockElement !== renderer.domElement) requestLock();
  e.preventDefault();
  if (e.button === 0) mouse.fire = true;
  else if (e.button === 2) recenterAim();
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.fire = false; });
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('wheel', (e) => {
  if (game.phase !== 'fly' || game.paused) return;
  if (document.pointerLockElement !== renderer.domElement && !game.lockFallback) return;
  e.preventDefault();
  player.thr = clamp(player.thr - Math.sign(e.deltaY) * 0.06, 0.25, 1);
}, { passive: false });

// Enlisted-style pointer aim: mouse travel moves the white pointer over the
// view; its offset from the centre is the stick deflection, so it stays where
// it is put (the aircraft keeps turning while the pointer is held off centre).
document.addEventListener('mousemove', (e) => {
  const locked = document.pointerLockElement === renderer.domElement || game.lockFallback;
  if (!locked) return;
  if (game.phase !== 'fly' || game.paused) return;
  const R = gateRadius();
  let px = aim.x * R + e.movementX * CAM.mouseGain;
  let py = -aim.y * R + e.movementY * CAM.mouseGain;
  const d = Math.hypot(px, py);
  if (d > R) { px *= R / d; py *= R / d; }
  aim.x = px / R;
  aim.y = -py / R;
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  game.locked = locked;
  if (locked) game.lockOK = true;
  document.body.classList.toggle('locked', locked || (game.lockFallback && game.phase === 'fly' && !game.paused));
  if (!locked && game.lockOK && game.phase === 'fly' && !game.paused) pauseGame();
});
addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  if (game.phase === 'fly' && !game.paused) pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'fly' && !game.paused) pauseGame();
  RES.windowStart = 0; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity; RES.bad = 0; RES.good = 0;
});

$('startbtn').addEventListener('click', () => startGame());
$('againbtn').addEventListener('click', () => { if (game.phase === 'over') startGame(); });
$('changebtn').addEventListener('click', () => { if (game.phase === 'over') enterBrief(); });

/* ================================================================== guns */
const _gFwd = new THREE.Vector3(), _gRight = new THREE.Vector3(), _gUp = new THREE.Vector3();
const _gDir = new THREE.Vector3(), _gMuz = new THREE.Vector3(), _gCol = new THREE.Color();
const _gQ = new THREE.Quaternion(), _gScl = new THREE.Vector3();
const _botTint = new THREE.Color(0xff7a2e);
const _allyTint = new THREE.Color(0x62b8ff);
const _hitPos = new THREE.Vector3();
const _zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tab = new THREE.Vector3(), _tap = new THREE.Vector3(), _tcl = new THREE.Vector3();

function freeTracer() {
  let best = null;
  for (const t of pools.tracers) {
    if (t.life <= 0) return t;
    if (!best || t.life < best.life) best = t;
  }
  return best;
}
function killTracer(t) {
  t.life = 0;
  pools.tracerInst.setMatrixAt(t.idx, _zeroM);
  pools.tracerInst.instanceMatrix.needsUpdate = true;
}
function clearTracers() { for (const t of pools.tracers) killTracer(t); }
function clearPools() {
  clearTracers();
  for (const s of pools.smokes) { s.t = 0; s.life = 0; s.op = 0; }
  for (let i = 0; i < pools.smokes.length; i++) {
    pools.smokeInst.setMatrixAt(i, _zeroM);
    pools.smokeOpacity.array[i] = 0;
  }
  pools.smokeInst.instanceMatrix.needsUpdate = true;
  pools.smokeOpacity.needsUpdate = true;
  for (const s of pools.sparks) { s.life = 0; s.on = false; }
  for (let i = 0; i < pools.sparks.length; i++) pools.sparkInst.setMatrixAt(i, _zeroM);
  pools.sparkInst.instanceMatrix.needsUpdate = true;
}

function spawnRound(e, b, fwd, right, up, nose) {
  const t = freeTracer();
  if (!t) return;
  const conv = WORLD.convergence;
  const yOff = b.y - 0.02;
  _gDir.copy(fwd)
    .addScaledVector(right, -b.x / conv)
    .addScaledVector(up, -yOff / conv);
  _gDir.x += rnd(-1, 1) * b.g.spread;
  _gDir.y += rnd(-1, 1) * b.g.spread;
  _gDir.z += rnd(-1, 1) * b.g.spread;
  _gDir.normalize();
  _gMuz.copy(e.pos).addScaledVector(fwd, nose).addScaledVector(right, b.x).addScaledVector(up, yOff);
  t.mine = e === player;
  t.from.copy(_gMuz); t.cur.copy(_gMuz); t.prev.copy(_gMuz);
  t.vel.copy(_gDir).multiplyScalar(b.g.muzzle);
  t.max = (b.g.range / b.g.muzzle) * 1.06 + 0.12;
  t.life = t.max;
  t.gun = b.g;
  t.size = b.g.kind === 'heavy' ? 0.27 : b.g.cal >= 20 ? 0.185 : 0.115;
  t.src = e;
  // additive blending: colour brightness carries the old per-round opacity.
  // Player rounds keep the gun's colour, wingmen are tinted cool blue and
  // hostile rounds burn orange-red so streams can be told apart in a furball.
  _gCol.set(b.g.color);
  if (e.team === 'enemy') { _gCol.lerp(_botTint, 0.5); _gCol.multiplyScalar(0.82); }
  else if (e !== player) { _gCol.lerp(_allyTint, 0.42); _gCol.multiplyScalar(0.9); }
  else _gCol.multiplyScalar(0.97);
  pools.tracerInst.setColorAt(t.idx, _gCol);
  pools.tracerInst.instanceColor.needsUpdate = true;
  _gQ.setFromUnitVectors(FWD, _gDir);
  _gScl.set(t.size, t.size, 15 + t.size * 92 + b.g.cal * 0.32);
  t.mat.compose(_gMuz, _gQ, _gScl);
  pools.tracerInst.setMatrixAt(t.idx, t.mat);
  pools.tracerInst.instanceMatrix.needsUpdate = true;
}

// Runs every fixed frame for one aircraft: barrel rates of fire, ammunition,
// heat, tracer creation. Returns which sound classes fired this frame.
const _gunOut = { firing: false, mg: false, cannon: false, heavy: false, shots: 0, maxKick: 0, maxCal: 0 };
function updateGuns(e, wantFire, dt) {
  const rt = e.rt, T = e.tune;
  const out = _gunOut;
  out.firing = false; out.mg = false; out.cannon = false; out.heavy = false; out.shots = 0; out.maxKick = 0; out.maxCal = 0; out.cooledNow = false; out.overheatedNow = false;
  // barrel cooling / cook-off recovery
  rt.heat = Math.max(0, rt.heat - T.cool * dt);
  if (rt.overheated && rt.heat <= 0.5) { rt.overheated = false; out.cooledNow = true; }
  if (rt.heat < T.heatWarn - 0.12) rt.heatWarned = false;

  const canFire = wantFire && !rt.overheated && !e.dead && rt.ammo > 0;
  if (!canFire) {
    for (const b of rt.barrels) if (b.cd > 0) b.cd = Math.max(0, b.cd - dt);
    return out;
  }
  _gFwd.set(0, 0, -1).applyQuaternion(e.quat);
  _gRight.set(1, 0, 0).applyQuaternion(e.quat);
  _gUp.set(0, 1, 0).applyQuaternion(e.quat);
  const nose = T.spec.length * 0.42;
  for (const b of rt.barrels) {
    b.cd -= dt;
    let guard = 0;
    while (b.cd <= 0 && b.ammo > 0.001 && !rt.overheated && guard++ < 3) {
      b.cd += 60 / b.g.rpm;
      b.ammo -= 1;
      rt.rounds++;
      out.shots++;
      out.firing = true;
      out[b.g.sound] = true;
      out.maxKick = Math.max(out.maxKick, b.g.kick);
      out.maxCal = Math.max(out.maxCal, b.g.cal);
      rt.heat += b.g.heat;
      spawnRound(e, b, _gFwd, _gRight, _gUp, nose);
      if (rt.heat >= 1) {
        rt.heat = 1;
        rt.overheated = true;
        out.overheatedNow = true;
        break;
      }
    }
    if (b.ammo <= 0.001) b.cd = Math.max(b.cd, 0);
  }
  syncGunRows(rt);
  return out;
}

function segHitParam(p, a, b, hr) {
  _tab.subVectors(b, a);
  _tap.subVectors(p, a);
  const l2 = _tab.lengthSq();
  const t = l2 > 0 ? clamp(_tap.dot(_tab) / l2, 0, 1) : 0;
  _tcl.copy(a).addScaledVector(_tab, t);
  return _tcl.distanceToSquared(p) < hr * hr ? t : -1;
}

function feedAdd(text, side) {
  game.feed.push({ text, side: side || 'info', t: game.time });
  if (game.feed.length > 5) game.feed.shift();
}

function updateTracers(dt, live) {
  for (const t of pools.tracers) {
    if (t.life <= 0) continue;
    t.life -= dt;
    t.prev.copy(t.cur);
    t.vel.y -= 4.2 * dt;
    t.cur.addScaledVector(t.vel, dt);
    if (t.cur.y < 1.2) { killTracer(t); continue; }
    if (live) {
      const src = t.src;
      const opp = src && src.team === 'enemy' ? [player, ...allies] : enemies;
      let hit = null, hitT = 2, hx = 0, hy = 0, hz = 0;
      for (const tgt of opp) {
        if (tgt.dead || tgt.gone) continue;
        const hr = t.gun.kind === 'heavy' ? tgt.tune.hitRadius * 0.92 : tgt.tune.hitRadius;
        const tt = segHitParam(tgt.pos, t.prev, t.cur, hr);
        if (tt >= 0 && tt < hitT) { hit = tgt; hitT = tt; hx = _tcl.x; hy = _tcl.y; hz = _tcl.z; }
      }
      if (hit) {
        _hitPos.set(hx, hy, hz);
        const gun = t.gun;
        killTracer(t);
        hitPlane(hit, _hitPos, gun, src);
        continue;
      }
    }
    if (t.life <= 0) { killTracer(t); continue; }
    t.mat.elements[12] = t.cur.x; t.mat.elements[13] = t.cur.y; t.mat.elements[14] = t.cur.z;
    pools.tracerInst.setMatrixAt(t.idx, t.mat);
    pools.tracerInst.instanceMatrix.needsUpdate = true;
  }
}

function explodeAt(pos, big) {
  burstSparks(pools, pos, big ? 26 : 8);
  for (let i = 0; i < (big ? 9 : 3); i++) {
    emitSmoke(pools, pos.x + rnd(-4, 4), pos.y + rnd(-2, 4), pos.z + rnd(-4, 4), true);
  }
  SFX.boom(big ? 1 : 0.4);
}

function enemiesAllDown() {
  for (const e of enemies) if (!e.dead) return false;
  return true;
}

// A fighter has been shot down. Credits the kill, posts to the feed and ends
// the sortie when the player goes down or the last hostile is destroyed.
function killPlane(target, src, gun, heavy) {
  if (target.dead) return;
  target.dead = true; target.dyingT = 0;
  explodeAt(target.pos, true);
  if (target === player) {
    game.enemyKills++;
    if (game.mode === 'squad') feedAdd('You are down.', 'enemy');
    endGame(false, 'Shot down by ' + (src ? src.label : 'the enemy') + '.');
    return;
  }
  if (src === player) {
    game.kills++;
    game.hitKill = true; game.hitKillT = game.time; game.hitMag = 1;
    SFX.hitTick(true, heavy);
    feedAdd(target.label + ' is down.', 'ally');
  } else if (src && src.team === 'ally') {
    game.allyKills++;
    feedAdd(target.label + ' is down \u2014 ' + src.label + ' scores.', 'ally');
  } else {
    game.enemyKills++;
    feedAdd(target.label + ' is down \u2014 ' + (src ? src.label : 'hostile') + ' scores.', 'enemy');
  }
  if (target.team === 'enemy' && enemiesAllDown()) {
    game.focus = target;
    if (game.mode === 'duel') endGame(true, target.label + ' is down.');
    else endGame(true, 'All enemy fighters are down.');
  }
}

function hitPlane(target, pos, gun, src) {
  if (target.dead || target.gone || game.phase !== 'fly') return;
  const heavy = gun.kind === 'heavy' || gun.kind === 'cannon';
  const dmg = gun.dmg;
  const srcTeam = src ? src.team : (target.team === 'enemy' ? 'ally' : 'enemy');
  if (game.traceHits) {
    game.traceHits.push([target.team === 'enemy' ? 'enemy' : 'ally', +game.time.toFixed(3), gun.id,
      src === player ? game.rounds : -1, pos.toArray().map((v) => +v.toFixed(1))]);
  }
  burstSparks(pools, pos, heavy ? (gun.kind === 'heavy' ? 12 : 7) : 3);
  if (Math.random() < (heavy ? 0.42 : 0.14)) emitSmoke(pools, pos.x, pos.y, pos.z, false);

  if (srcTeam === 'ally' && target.team === 'enemy') {
    if (src === player) {
      game.hits++;
      game.hitT = game.time;
      game.hitHeavy = heavy;
      game.hitMag = Math.max(game.hitMag, gun.kind === 'heavy' ? 1 : heavy ? 0.72 : 0.42);
      if (game.time - game.lastTick > 0.055) {
        game.lastTick = game.time;
        SFX.hitTick(false, heavy);
      }
    }
    target.hull -= dmg;
    if (target.pilot) target.pilot.hitCount = (target.pilot.hitCount || 0) + 1;
  } else if (srcTeam === 'enemy' && target.team === 'ally') {
    target.hull -= dmg;
    if (target === player) {
      game.taken++;
      game.dmgTaken += dmg;
      game.shake = Math.min(1, game.shake + (gun.kind === 'heavy' ? 0.55 : heavy ? 0.32 : 0.13));
      game.vig = Math.min(1, game.vig + (gun.kind === 'heavy' ? 0.55 : heavy ? 0.34 : 0.18));
      if (game.time - game.lastTakenSfx > 0.07) {
        game.lastTakenSfx = game.time;
        SFX.hit();
      }
    }
    if (target.pilot) target.pilot.hitCount = (target.pilot.hitCount || 0) + 1;
  }
  target.hull = Math.max(0, target.hull);
  target.hullFrac = clamp(target.hull / target.hullMax, 0, 1);
  if (target.hull <= 0) killPlane(target, src, gun, heavy);
}

function terrainHit(p) {
  if (p.pos.y > 360) return false;
  for (const c of world.colliders) {
    if (Math.abs(p.pos.x - c.x) < c.hx &&
        Math.abs(p.pos.z - c.z) < c.hz &&
        p.pos.y < c.top + 3) return true;
  }
  return false;
}
function splashPlane(p, big) {
  if (p.splashed) return;
  p.splashed = true;
  p.gone = true;
  if (p.mesh) p.mesh.visible = false;
  explodeAt(_hitPos.set(p.pos.x, 2, p.pos.z), big);
  p.pos.y = 2;
  emitSmoke(pools, p.pos.x, 4, p.pos.z, true);
}

// Unforced loss: sea, cliffs or the barrage balloon.
function crashPlane(e, how) {
  if (e.dead) return;
  if (e === player) {
    e.dead = true;
    if (how === 'sea') {
      splashPlane(e, true);
      endGame(false, 'Hit the water at ' + Math.round(e.speed * 3.6) + ' km/h.');
    } else if (how === 'balloon') {
      e.gone = true; e.mesh.visible = false;
      explodeAt(_hitPos.set(e.pos.x, 620, e.pos.z), true);
      endGame(false, 'Flew into a barrage balloon.');
    } else {
      e.gone = true; e.mesh.visible = false;
      explodeAt(e.pos, true);
      endGame(false, 'Flew into the cliffs.');
    }
    return;
  }
  e.dead = true; e.dyingT = 0; e.gone = true;
  if (how === 'sea') splashPlane(e, true);
  else { if (e.mesh) e.mesh.visible = false; explodeAt(how === 'balloon' ? _hitPos.set(e.pos.x, 620, e.pos.z) : e.pos, true); }
  const what = how === 'sea' ? 'hit the water' : how === 'balloon' ? 'hit a barrage balloon' : 'flew into the cliffs';
  if (e.team === 'enemy') game.allyKills++; else game.enemyKills++;
  feedAdd(e.label + ' ' + what + '.', e.team === 'enemy' ? 'ally' : 'enemy');
  if (e.team === 'enemy' && enemiesAllDown()) {
    game.focus = e;
    if (game.mode === 'duel') {
      endGame(true, how === 'sea' ? e.label + ' hit the water.'
        : how === 'balloon' ? e.label + ' flew into a barrage balloon.' : e.tune.name + ' flew into the cliffs.');
    } else endGame(true, 'All enemy fighters are down.');
  }
}

/* ============================================================== round flow */
const _spawn = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), speed: 0 };
const _tmpA = new THREE.Vector3(), _tmpB = new THREE.Vector3();

function pickOpening() {
  if (game.forceOpening) {
    const p = game.forceOpening;
    game.forceOpening = null;
    if (AI.PATTERNS.includes(p)) return p;
  }
  if (!game.bag.length) {
    const bag = AI.PATTERNS.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = bag[i]; bag[i] = bag[j]; bag[j] = t;
    }
    if (bag.length > 1 && bag[bag.length - 1] === game.opening) {
      const t = bag[0]; bag[0] = bag[bag.length - 1]; bag[bag.length - 1] = t;
    }
    game.bag = bag;
  }
  return game.bag.pop();
}

function placeBody(e, pos, dir, speed, thr) {
  e.pos.copy(pos);
  e.vel.copy(dir).multiplyScalar(speed);
  e.omega.set(0, 0, 0);
  e.ctrl.roll = e.ctrl.pitch = e.ctrl.yaw = 0;
  e.cmd.roll = e.cmd.pitch = e.cmd.yaw = 0;
  e.rates.roll = e.rates.pitch = e.rates.yaw = 0;
  e.ff.roll = e.ff.pitch = e.ff.yaw = 0;
  aimPlaneAlong(e, dir, speed);
  e.sThr = thr; e.thr = thr;
  e.gLoad = 1; e.stalled = false; e.buffet = 0; e.limiter = 1; e.alpha = 0; e.beta = 0;
  e.dead = false; e.gone = false; e.splashed = false; e.fire = false; e.dyingT = 0;
  e.rt = makeGunState(e.tune);
  e.hull = e.tune.hull; e.hullMax = e.tune.hull; e.hullFrac = 1;
  e.smokeT = 0; e.propSpin = Math.random() * 6;
}

function prepEntity(e, spec, team, label) {
  if (!e.mesh || e.spec.id !== spec.id) setEntityMesh(e, spec);
  e.spec = spec; e.tune = tuneFor(spec); e.team = team; e.label = label || spec.pilot;
}

// Player selection highlight: the hostile nearest the nose, with hysteresis
// so the bracket does not flicker between two bandits in a turning fight.
function pickHudTarget(force) {
  let best = null, bestScore = Infinity;
  const fwd = _tmpA.set(0, 0, -1).applyQuaternion(player.quat);
  for (const e of enemies) {
    if (e.dead || e.gone || e.hull <= 0) continue;
    const dx = e.pos.x - player.pos.x, dy = e.pos.y - player.pos.y, dz = e.pos.z - player.pos.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const front = clamp((dx * fwd.x + dy * fwd.y + dz * fwd.z) / d, 0, 1);
    let score = d - 280 * front;
    if (!force && e === game.hudTarget) score -= 550;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  game.hudTarget = best;
  return best;
}

function setupSquadSpawns(ownSpec, foeSpec) {
  const F = new THREE.Vector3(0, 0, -1), R = new THREE.Vector3(1, 0, 0), U = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), d = new THREE.Vector3();
  // wingmen in loose echelon behind and beside the player, closing on his course
  const offs = [[-66, 20, 70], [68, 12, 82], [0, 42, 138]];
  for (let i = 0; i < allies.length; i++) {
    const e = allies[i], o = offs[i];
    prepEntity(e, ownSpec, 'ally', ALLY_NAMES[i]);
    p.copy(player.pos).addScaledVector(F, -o[2]).addScaledVector(R, o[0]).addScaledVector(U, o[1]);
    q.copy(player.pos).addScaledVector(F, 900).addScaledVector(R, o[0] * 0.35);
    d.subVectors(q, p).normalize();
    placeBody(e, p, d, 158, 1);
    const skill = clamp((ownSpec.skill || 0.8) * 1.02, 0.6, 0.95);
    e.pilot = AI.newPilot(skill, { seed: (Math.random() * 1e9) >>> 0, fireLock: 1.15 + rnd(0, 0.7) });
    e.pilot.hitCount = 0; e.pilot.target = null; e.pilot.retargetT = 0;
  }
  // hostile formation: two ragged waves ahead, converging on the player's section
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    prepEntity(e, foeSpec, 'enemy', i === 0 ? foeSpec.pilot : foeSpec.pilot + ' ' + (i + 1));
    const col = i % 4, row = Math.floor(i / 4);
    const f = 1340 + ((i * 37) % 3) * 170 + rnd(-70, 70);
    const r = (col - 1.5) * 340 + rnd(-70, 70);
    const u = -130 + row * 500 + rnd(-70, 70);
    p.copy(player.pos).addScaledVector(F, f).addScaledVector(R, r).addScaledVector(U, u);
    p.y = clamp(p.y, 650, 3600);
    const tt = p.distanceTo(player.pos) / 172;
    q.copy(player.pos).addScaledVector(player.vel, tt * rnd(0.70, 0.86)).addScaledVector(R, rnd(-80, 80));
    d.subVectors(q, p).normalize();
    placeBody(e, p, d, rnd(166, 184), 1);
    const skill = i === 0 ? foeSpec.skill
      : clamp(foeSpec.skill - 0.055 - i * 0.012 + rnd(-0.03, 0.03), 0.58, 0.95);
    e.pilot = AI.newPilot(skill, { seed: (Math.random() * 1e9) >>> 0, fireLock: 1.1 + rnd(0, 0.9) });
    e.pilot.hitCount = 0; e.pilot.target = null; e.pilot.retargetT = 0;
  }
}

function setupRound() {
  const ownSpec = PLANES[game.selected], foeSpec = PLANES[game.enemy];
  if (!player.mesh || player.spec.id !== ownSpec.id) setEntityMesh(player, ownSpec);
  player.tune = tuneFor(ownSpec); player.team = 'ally'; player.label = 'You';
  if (!player.cockpit || player.cockpitSpec !== ownSpec.id) {
    setCockpit(ownSpec, player.tune);
    player.cockpitSpec = ownSpec.id;
  }
  setActiveSquad();
  // park every pooled airframe; the active ones are placed below
  for (const e of enemyPool.concat(allyPool)) {
    if (e.mesh) e.mesh.visible = false;
    e.dead = true; e.gone = true; e.pilot = null; e.fire = false;
  }
  placeBody(player, _tmpA.set(0, 1400, -3000), FWD, 158, 0.8);
  if (game.mode === 'duel') {
    prepEntity(bot, foeSpec, 'enemy', foeSpec.pilot);
    bot.tune.power *= 1.0;
    const pat = pickOpening();
    const sp = AI.openingSpawn(pat, player, _spawn);
    placeBody(bot, sp.pos, sp.dir, sp.speed, 1);
    bot.pilot = AI.newPilot(foeSpec.skill, {
      seed: (Math.random() * 1e9) >>> 0,
      fireLock: (pat === 'bounce_high' || pat === 'bounce_close' || pat === 'rear_low')
        ? rnd(0.55, 0.95) : rnd(0.85, 1.35),
    });
    bot.pilot.hitCount = 0; bot.pilot.target = player; bot.pilot.retargetT = 1e9;
    game.opening = pat; game.openingLabel = sp.label; game.openingSeed = bot.pilot.seed;
  } else {
    setupSquadSpawns(ownSpec, foeSpec);
    game.opening = 'squad'; game.openingLabel = 'SCRAMBLE \u00b7 4 vs 8'; game.openingSeed = 0;
  }

  game.time = 0; game.rounds = 0; game.hits = 0; game.taken = 0; game.dmgTaken = 0;
  game.kills = 0; game.allyKills = 0; game.enemyKills = 0; game.feed = []; game.focus = null; game.hudTarget = null;
  _feedHtml = null;
  game.hitT = -9; game.hitKillT = -9; game.hitMag = 0; game.hitKill = false; game.hitHeavy = false;
  game.shake = 0; game.vig = 0; game.kick = 0; game.win = false; game.why = '';
  game.endShown = false; game.endAt = 0; game.deathT = 0; game.deathAngle = Math.random() * TAU;
  game.snapCam = true; game.lastStall = -9; game.lastTick = -9; game.lastTakenSfx = -9; game.lastWarn = -9; game.lastHotSfx = -9;
  game.botShots = 0; game.paused = false; game.lastWarnText = '';
  $('paused').classList.add('hidden');
  $('hint').classList.add('hidden');
  buildGunRows(player);
  $('bandwho').textContent = foeSpec.name.toUpperCase() + ' \u00b7 ' + foeSpec.pilot.toUpperCase();
  $('bandsub').textContent = '';
  $('bandwho').style.color = '';
  $('hitmark').classList.remove('on', 'kill', 'heavy');
  $('hitmark').style.opacity = '0';
  $('reticle').classList.remove('hot', 'warm');
  el.warn.textContent = '';
  el.warn.classList.remove('on', 'red');
  resetHudCache();

  pickHudTarget(true);
  for (const e of allPlanes()) {
    if (!e.mesh) continue;
    e.mesh.position.copy(e.pos); e.mesh.quaternion.copy(e.quat);
    e.mesh.visible = !e.gone && !(e === player && game.view === 'cockpit');
  }
  if (player.cockpit) {
    player.cockpit.group.visible = false;
    player.cockpit.markDirty();
  }
  if (game.mode === 'squad') feedAdd('SCRAMBLE \u2014 eight hostiles inbound. Good hunting.', 'info');

  recenterAim(); mouse.fire = false;
  for (const k in keys) keys[k] = false;
  clearPools();
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld;
  camera.fov = game.view === 'cockpit' ? CAM.cockpitFov : CAM.fov;
  camera.updateProjectionMatrix();
  document.body.classList.toggle('cockpit-view', game.view === 'cockpit');
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

function startGame() {
  if (game.phase === 'fly') return;
  SFX.ensure();
  SFX.startBed();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  $('briefing').classList.add('hidden');
  $('endsheet').classList.add('hidden');
  $('hud').classList.remove('hidden');
  game.phase = 'fly';
  setupRound();
  requestLock();
  last = performance.now();
}

function enterBrief() {
  game.phase = 'brief'; game.paused = false; game.endShown = false;
  $('hud').classList.add('hidden');
  $('endsheet').classList.add('hidden');
  $('paused').classList.add('hidden');
  $('briefing').classList.remove('hidden');
  document.body.classList.remove('locked', 'cockpit-view');
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
  clearPools(); recenterAim(); mouse.fire = false;
  for (const k in keys) keys[k] = false;

  setEntityMesh(player, PLANES[game.selected]);
  setCockpit(PLANES[game.selected], player.tune);
  player.cockpitSpec = game.selected;
  player.cockpit.group.visible = false;
  player.cockpit.markDirty();
  placeBody(player, _tmpA.set(0, 1400, -3000), FWD, 152, 0.8);
  player.mesh.visible = true;

  setActiveSquad();
  for (const e of enemyPool.concat(allyPool)) {
    if (e.mesh) e.mesh.visible = false;
    e.dead = true; e.gone = true; e.pilot = null;
  }
  game.hudTarget = null; game.focus = null;
  game.view = 'chase'; game.snapCam = true;
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld; camera.fov = 40; camera.updateProjectionMatrix();
  renderBrief();
  updateBriefCam(0);
}
function resetAndStart() { if (game.phase === 'over') startGame(); }

function fmtTime(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return m + ':' + String(ss).padStart(2, '0');
}
function endGame(win, why) {
  if (game.phase !== 'fly') return;
  game.phase = 'over';
  game.win = win; game.why = why;
  game.endAt = performance.now() + (win ? 1500 : 1750);
  game.endShown = false; game.deathT = 0; game.deathAngle = Math.random() * TAU;
  game.paused = false;
  $('paused').classList.add('hidden');
  $('hud').classList.add('hidden');
  for (const k in keys) keys[k] = false;
  mouse.fire = false;
  recenterAim();
  clearTracers();
  if (player.cockpit) player.cockpit.group.visible = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
  document.body.classList.remove('locked', 'cockpit-view');
}
function showEndSheet() {
  if (game.endShown) return;
  game.endShown = true;
  const own = PLANES[game.selected], foe = PLANES[game.enemy];
  $('verdict').textContent = game.win ? 'VICTORY' : 'DOWNED';
  $('verdict').className = game.win ? 'good' : 'bad';
  $('why').textContent = game.why;
  $('matchup').textContent = game.mode === 'squad'
    ? own.name + ' \u00d7 4  \u00b7  ' + foe.name + ' \u00d7 8'
    : own.name + '  \u00b7  ' + foe.name;
  $('st-time').textContent = fmtTime(game.time);
  $('st-kills').textContent = String(game.kills);
  $('st-rounds').textContent = String(game.rounds);
  $('st-hits').textContent = String(game.hits);
  $('st-acc').textContent = game.rounds > 0 ? Math.round((game.hits / game.rounds) * 100) + '%' : '\u2014';
  $('st-taken').textContent = String(game.taken);
  $('endsheet').classList.remove('hidden');
}

/* ============================================================== player input */
const _in = { x: 0, y: 0, roll: 0, thr: 0.8, fire: false, aimPt: null, aimDist: 650 };
const _aimWorld = new THREE.Vector3(), _aimRay = new THREE.Vector3(), _aimRight = new THREE.Vector3(), _aimUp = new THREE.Vector3();
const _aimFwd = new THREE.Vector3(), _aimEye = new THREE.Vector3();
const _aimRel = new THREE.Vector3(), _aimLead = new THREE.Vector3(), _yUp = new THREE.Vector3(0, 1, 0);
function readPlayerInput(dt) {
  const k = 1 - Math.exp(-dt * 26);
  aimSm.x += (aim.x - aimSm.x) * k;
  aimSm.y += (aim.y - aimSm.y) * k;
  const dz = (v) => {
    const a = Math.abs(v), d = CAM.dead;
    return a <= d ? 0 : Math.sign(v) * Math.min(1, (a - d) / (1 - d));
  };
  const kp = ((keys.KeyW || keys.ArrowUp) ? 1 : 0) - ((keys.KeyS || keys.ArrowDown) ? 1 : 0);
  // A/D = manual roll (deliberate roll-over); the pointer steers the turn
  _in.roll = ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  _in.x = clamp(dz(aimSm.x), -1, 1);
  _in.y = clamp(dz(aimSm.y) + kp, -1, 1);
  const th = ((keys.ShiftLeft || keys.ShiftRight) ? 1 : 0) - ((keys.ControlLeft || keys.ControlRight) ? 1 : 0);
  _in.thr = clamp(player.thr + th * 0.62 * dt, 0.25, 1);
  _in.fire = !!keys.Space || mouse.fire;
  // The pointer circle picks a point in the world along the camera ray, and the
  // nose is aimed from the aircraft itself at that point, so the chase camera's
  // offset adds no parallax. The depth is the firing solution (the exact
  // intercept the sight pipper marks), so a circle sitting on the pipper puts
  // the gun line through the pipper's world point and the rounds fly there.
  const inCockpit = game.view === 'cockpit' && !player.dead && !player.gone;
  if (inCockpit) {
    // The cockpit camera looks along the trailing view direction with the
    // pilot's own head-up vector (rolled with the airframe, see updateCamera).
    // Build the pointer ray in that exact camera frame, from the pilot's eye,
    // so the circle pixel, the aim ray and the gun line agree through any bank.
    _aimFwd.copy(player.viewFwd);
    _aimUp.set(0, 1, 0).applyQuaternion(player.quat);
    _aimRight.crossVectors(_aimFwd, _aimUp);
    if (_aimRight.lengthSq() < 1e-6) _aimRight.set(1, 0, 0).applyQuaternion(player.quat);
    _aimRight.normalize();
    _aimUp.crossVectors(_aimRight, _aimFwd).normalize();
    _aimEye.set(player.eye[0], player.eye[1], player.eye[2]).applyQuaternion(player.quat).add(player.pos);
  } else {
    _aimFwd.copy(player.viewFwd);
    _aimRight.crossVectors(player.viewFwd, _yUp);
    if (_aimRight.lengthSq() < 1e-6) _aimRight.set(1, 0, 0); else _aimRight.normalize();
    _aimUp.crossVectors(_aimRight, player.viewFwd).normalize();
    _aimEye.copy(camera.position);
  }
  const kA = Math.tan(player.tune.fcs.pursuit.aimAngle);
  _aimRay.copy(_aimFwd).addScaledVector(_aimRight, _in.x * kA).addScaledVector(_aimUp, _in.y * kA).normalize();
  let aimD = 650;
  const ht = (game.hudTarget && !game.hudTarget.dead && !game.hudTarget.gone) ? game.hudTarget : pickHudTarget(false);
  if (ht) {
    const mz = player.tune.muzzle;
    _aimRel.subVectors(ht.pos, player.pos);
    const rv = _aimRel.dot(ht.vel);
    const qa = Math.max(1, mz * mz - ht.vel.lengthSq());
    const tt = (rv + Math.sqrt(Math.max(0, rv * rv + qa * _aimRel.lengthSq()))) / qa;
    _aimLead.copy(ht.pos).addScaledVector(ht.vel, tt);
    _aimLead.y += 0.5 * 4.2 * tt * tt;
    aimD = Math.max(40, _aimLead.distanceTo(camera.position));
  }
  _aimWorld.copy(_aimEye).addScaledVector(_aimRay, aimD);
  _in.aimPt = _aimWorld;
  _in.aimDist = Math.max(40, _aimWorld.distanceTo(player.pos));
  game.aimDist = _in.aimDist;
  return _in;
}

/* ============================================================== simulation */
const _balloonPos = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0), ROLL_AXIS = new THREE.Vector3(0, 0, -1);
const _qStall = new THREE.Quaternion(), _qRoll = new THREE.Quaternion(), _nf = new THREE.Vector3();

function cockpitState() {
  return {
    time: game.time, clock: 3600 * 10 + 42 * 60 + game.time,
    speed: player.speed, kmh: player.speed * 3.6, mph: player.speed * 2.23694,
    altM: Math.max(0, player.pos.y), altFt: Math.max(0, player.pos.y) * 3.28084,
    vy: player.vel.y, fpm: player.vel.y * 196.85,
    thr: player.thr, pitch: player.pitch, bank: player.bank, hdg: player.hdg,
    beta: player.beta, rates: player.rates, gLoad: player.gLoad,
    hullFrac: player.hullFrac, heat: player.rt.heat, overheated: player.rt.overheated,
    stalled: player.stalled, oxygen: 0.82,
    guns: player.rt.rows.map((r) => ({ label: r.label, ammo: r.ammo, max: r.max })),
  };
}

function syncVisuals(dt) {
  const showCockpit = game.phase === 'fly' && game.view === 'cockpit' && !player.dead && !player.gone;
  for (const e of allPlanes()) {
    if (!e.mesh) continue;
    e.mesh.position.copy(e.pos);
    e.mesh.quaternion.copy(e.quat);
    e.mesh.visible = !e.gone && !(e === player && showCockpit);
    if (!e.gone) {
      const prop = e.mesh.userData.prop;
      if (prop) prop.rotation.z += dt * (e === player ? 22 + Math.abs(e.thr) * 95 : 24 + Math.abs(e.thr) * 86);
    }
  }
  const cp = player.cockpit;
  if (cp) {
    cp.group.visible = showCockpit;
    if (showCockpit) {
      _tmpB.set(player.eye[0], player.eye[1], player.eye[2]).applyQuaternion(player.quat).add(player.pos);
      cp.group.position.copy(_tmpB);
      cp.group.quaternion.copy(player.quat);
      cp.update(dt, cockpitState());
    }
  }
}

function damageSmoke(dt) {
  for (const e of allPlanes()) {
    if (e.dead || e.gone) continue;
    if (e.hullFrac < 0.34) {
      e.smokeT -= dt;
      if (e.smokeT <= 0) {
        e.smokeT = e.hullFrac < 0.15 ? 0.085 : 0.16;
        emitSmoke(pools, e.pos.x, e.pos.y, e.pos.z, e.hullFrac < 0.15);
      }
    }
    if (e.hullFrac < 0.15 && Math.random() < dt * 16) {
      _tmpB.set(0, 0, 1).applyQuaternion(e.quat).multiplyScalar(e.tune.spec.length * 0.3).add(e.pos);
      burstSparks(pools, _tmpB, 1);
    }
  }
}

// Team-aware target selection. Every pilot sticks with its quarry for several
// seconds, and committing more guns to a target already being chased costs
// score, so a scramble spreads into a set of small fights instead of all eight
// hostiles piling onto the player's tail at once.
function assignAITargets(dt) {
  const counts = new Map();
  for (const e of enemies) {
    const P = e.pilot;
    if (P && P.target && !P.target.dead) counts.set(P.target, (counts.get(P.target) || 0) + 1);
  }
  for (const e of allies) {
    const P = e.pilot;
    if (P && P.target && !P.target.dead) counts.set(P.target, (counts.get(P.target) || 0) + 1);
  }
  const pick = (e, cands) => {
    const P = e.pilot;
    if (!P) return;
    P.retargetT -= dt;
    const cur = P.target;
    const curOK = cur && !cur.dead && !cur.gone && cur.hull > 0;
    if (curOK && P.retargetT > 0) return;
    let best = null, bestScore = Infinity;
    for (const c of cands) {
      if (!c || c.dead || c.gone || c.hull <= 0) continue;
      const d = c.pos.distanceTo(e.pos);
      const cnt = counts.get(c) || 0;
      let score = d + cnt * 380 + rnd(0, 200);
      if (c === cur) score -= 340;
      // an opponent lining up on us is a more urgent problem than a distant one
      if (c.pilot && c.pilot.target === e && d < 750) score -= 240;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best && best !== cur) {
      if (cur && (counts.get(cur) || 0) > 0) counts.set(cur, counts.get(cur) - 1);
      P.target = best;
      counts.set(best, (counts.get(best) || 0) + 1);
    }
    P.retargetT = 5.5 + rnd(0, 4.0);
  };
  if (game.mode === 'duel') {
    const P = enemies[0].pilot;
    if (P) { P.target = player; P.retargetT = 1e9; }
    return;
  }
  const enemyCands = [player, ...allies];
  for (const e of enemies) if (!e.dead && !e.gone) pick(e, enemyCands);
  for (const e of allies) if (!e.dead && !e.gone) pick(e, enemies);
}

function stepAIPlane(e, dt) {
  const P = e.pilot;
  if (!P) return;
  const tgt = P.target;
  if (!tgt || tgt.dead || tgt.gone || tgt.hull <= 0 || !planeAlive(tgt)) return;
  const dec = AI.think(P, {
    bot: e, target: tgt, T: e.tune, tT: tgt.tune,
    time: game.time, dt, hits: P.hitCount || 0, ceiling: 4600,
  });
  e.fire = dec.fire;
  stepFlight(e, dec, e.tune, dt);
  const g = updateGuns(e, dec.fire, dt);
  if (g.firing) {
    game.botShots += g.shots;
    const d = e.pos.distanceTo(player.pos);
    if (d < 1700) SFX.botGun(d, g.heavy ? 'heavy' : g.cannon ? 'cannon' : 'mg');
  }
}

function updateFly(dt) {
  game.time += dt;

  const input = readPlayerInput(dt);
  stepFlight(player, input, player.tune, dt);
  const pg = updateGuns(player, input.fire, dt);
  game.rounds = player.rt.rounds;
  SFX.gunTick(dt, pg.firing, { mg: pg.mg, cannon: pg.cannon, heavy: pg.heavy });
  if (pg.firing) {
    game.kick = Math.min(1, game.kick + pg.maxKick * 0.16 + 0.025);
    game.shake = Math.min(1, game.shake + pg.maxKick * 0.06);
  } else {
    game.kick = Math.max(0, game.kick - dt * 4.2);
  }
  if (pg.overheatedNow) { SFX.overheat(); game.lastHotSfx = game.time; }
  if (pg.cooledNow) SFX.cool();
  if (player.rt.heat > player.tune.heatWarn && !player.rt.heatWarned) {
    player.rt.heatWarned = true;
    SFX.hot();
  }
  // while the guns stay overheated, a quiet reminder tick once every 1.5 s
  if (player.rt.overheated && game.time - game.lastHotSfx > 1.5) {
    game.lastHotSfx = game.time;
    SFX.overheatTick();
  }

  // hostile and friendly pilots: same instructor, their own airframes
  assignAITargets(dt);
  for (const e of allies) {
    if (e.dead) {
      if (!e.gone) {
        e.dyingT += dt; spiral(e, dt, 0.85);
        if (e.pos.y < 8) splashPlane(e, true);
        else if (e.dyingT > 4.5 || e.pos.y < 12) { e.gone = true; if (e.mesh) e.mesh.visible = false; }
      }
    } else stepAIPlane(e, dt);
  }
  for (const e of enemies) {
    if (e.dead) {
      if (!e.gone) {
        e.dyingT += dt; spiral(e, dt, 0.85);
        if (e.pos.y < 8) splashPlane(e, true);
        else if (e.dyingT > 4.5 || e.pos.y < 12) { e.gone = true; if (e.mesh) e.mesh.visible = false; }
      }
    } else stepAIPlane(e, dt);
  }

  // the world
  world.balloon.position.y = 620 + Math.sin(game.time * 0.24) * 11;
  world.balloon.getWorldPosition(_balloonPos);
  for (const e of allPlanes()) {
    if (e.dead || e.gone) continue;
    if (e.pos.distanceTo(_balloonPos) < 19) crashPlane(e, 'balloon');
    if (game.phase !== 'fly') return;
  }
  for (const e of allPlanes()) {
    if (e.dead || e.gone) continue;
    if (e.pos.y < 12) crashPlane(e, 'sea');
    else if (terrainHit(e)) crashPlane(e, 'cliffs');
    if (game.phase !== 'fly') return;
  }

  syncVisuals(dt);
  updateTracers(dt, true);
  updateSmokes(pools, dt);
  updateSparks(pools, dt);
  damageSmoke(dt);
  SFX.engine(player.thr, player.speed);
  if (player.stalled && game.time - game.lastStall > 1.7) {
    game.lastStall = game.time;
    SFX.stall();
  }
  if (game.hitMag > 0) game.hitMag = Math.max(0, game.hitMag - dt * 2.6);
  updateCamera(dt);
  updateHUD();
  game.vig = Math.max(0, game.vig - dt * 1.4);
  game.shake = Math.max(0, game.shake - dt * 2.2);
}

/* ================================================================ death cam */
function spiral(p, dt, rate) {
  p.quat.multiply(_qStall.setFromAxisAngle(X_AXIS, -0.9 * dt * rate));
  p.quat.multiply(_qRoll.setFromAxisAngle(ROLL_AXIS, 1.5 * dt * rate));
  p.quat.normalize();
  p.speed = Math.min(245, p.speed + 26 * dt);
  _nf.set(0, 0, -1).applyQuaternion(p.quat);
  p.pos.addScaledVector(_nf, p.speed * dt);
  p.pos.y -= 6 * dt;
  p.smokeT -= dt;
  if (p.smokeT <= 0) {
    p.smokeT = 0.06;
    emitSmoke(pools, p.pos.x, p.pos.y, p.pos.z, true);
    burstSparks(pools, p.pos, 1);
  }
}

function updateDeathCam(dt) {
  game.deathT += dt;
  game.time += dt;
  for (const e of allPlanes()) {
    if (e.dead && !e.gone) {
      spiral(e, dt, e === player ? 1 : 0.85);
      e.dyingT = (e.dyingT || 0) + dt;
      if (e.pos.y < 8) splashPlane(e, true);
      else if (e.dyingT > 6 && e !== game.focus) { e.gone = true; if (e.mesh) e.mesh.visible = false; }
    }
  }
  if (!player.dead && !player.gone) stepFlight(player, { x: 0, y: 0, thr: 0.8 }, player.tune, dt);
  assignAITargets(0);
  for (const e of [...allies, ...enemies]) {
    if (e.dead || e.gone || !e.pilot) continue;
    const tgt = e.pilot.target;
    if (tgt && planeAlive(tgt)) {
      const dec = AI.think(e.pilot, {
        bot: e, target: tgt, T: e.tune, tT: tgt.tune,
        time: game.time, dt, hits: e.pilot.hitCount || 0, ceiling: 4600,
      });
      stepFlight(e, dec, e.tune, dt);
    }
  }
  for (const e of allPlanes()) {
    if (!e.mesh) continue;
    e.mesh.position.copy(e.pos);
    e.mesh.quaternion.copy(e.quat);
    e.mesh.visible = !e.gone;
    const prop = e.mesh.userData.prop;
    if (prop) prop.rotation.z += dt * (e.dead ? 9 : 72);
  }
  if (player.cockpit) player.cockpit.group.visible = false;

  updateTracers(dt, false);
  updateSmokes(pools, dt);
  updateSparks(pools, dt);
  damageSmoke(dt);
  SFX.engine(player.dead ? 0.08 : player.thr, player.speed);

  const focusEnt = player.dead ? player : (game.focus || enemies[0] || player);
  const focus = focusEnt.pos;
  const a = game.deathAngle + game.deathT * 0.26;
  camera.position.set(focus.x + Math.cos(a) * 34, Math.max(focus.y + 9, 8), focus.z + Math.sin(a) * 34);
  camera.up.set(0, 1, 0);
  camera.lookAt(focus.x, Math.max(focus.y, 3), focus.z);
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld; camera.fov = 54;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

/* ================================================================== camera */
const camPos = new THREE.Vector3();
let camFovCur = CAM.fov;
const _camFwd = new THREE.Vector3(), _camUp = new THREE.Vector3();
const _camUpStab = new THREE.Vector3(), _camUpSm = new THREE.Vector3(0, 1, 0);
const _camWant = new THREE.Vector3(), _camLook = new THREE.Vector3(), _eyeW = new THREE.Vector3();
// view direction: follows the nose with a first-order lag (see CAM.viewLag)
const viewFwd = new THREE.Vector3(0, 0, -1);
let viewInit = false;
const _noseFwd = new THREE.Vector3(), _viewAxis = new THREE.Vector3();
const _qView = new THREE.Quaternion(), _camM = new THREE.Matrix4();
const _vDir = new THREE.Vector3(), _vRight = new THREE.Vector3(), _vLook = new THREE.Vector3();

function updateBriefCam(dt) {
  game.briefT += dt;
  const a = 2.35 + Math.sin(game.briefT * 0.06) * 0.26;
  const r = 18.5;
  const t = player.pos;
  camera.position.set(
    t.x + Math.cos(a) * r,
    t.y + 3.3 + Math.sin(game.briefT * 0.17) * 0.5,
    t.z + Math.sin(a) * r,
  );
  camera.up.set(0, 1, 0);
  _vDir.subVectors(t, camera.position).normalize();
  _vRight.crossVectors(_vDir, camera.up).normalize();
  _vLook.copy(t).addScaledVector(_vRight, -4.6);
  _vLook.y += 0.1;
  camera.lookAt(_vLook);
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld; camera.fov = 40;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  player.mesh.position.copy(player.pos);
  player.mesh.quaternion.copy(player.quat);
  player.mesh.rotateZ(-0.15);
  player.mesh.rotateX(0.02);
  player.mesh.userData.prop.rotation.z += dt * 15;
}

function updateCamera(dt) {
  // The flight model owns the aim view (player.viewFwd): a horizon-stable
  // direction that trails the nose with a first-order lag. The chase camera
  // looks along it with a horizon-level up (so the chase rig stays steady).
  // The cockpit camera instead rides rigidly on the airframe (player.quat) so
  // its horizon, bank, pitch and perspective are the pilot's own.
  _noseFwd.set(0, 0, -1).applyQuaternion(player.quat);
  if (game.snapCam || !player.viewInit) {
    player.viewFwd.copy(_noseFwd);
    player.viewInit = true;
  }
  _camFwd.copy(player.viewFwd);
  // horizon-level up perpendicular to the view direction
  _camUp.set(0, 1, 0).addScaledVector(_camFwd, -_camFwd.y);
  if (_camUp.lengthSq() < 1e-4) _camUp.set(0, 1, 0).applyQuaternion(player.quat);
  _camUp.normalize();

  if (game.view === 'cockpit' && !player.dead && !player.gone) {
    // The cockpit camera lives in the pilot's head: it sits at the pilot's eye
    // on the airframe and its "up" is the pilot's own head-up vector, rolled
    // with the aircraft. Every bank, roll, pull or yaw therefore swings the
    // horizon, the terrain and the bandits across the canopy exactly as from
    // the seat — no horizon-stabilised gimbal. The view direction keeps the
    // small trailing lag (viewFwd) so the nose/gun line still converges under
    // the pointer circle instead of being pinned to the canopy centre.
    _eyeW.set(player.eye[0], player.eye[1], player.eye[2]).applyQuaternion(player.quat).add(player.pos);
    camera.position.copy(_eyeW);
    _camUp.set(0, 1, 0).applyQuaternion(player.quat);
    _camUp.addScaledVector(_camFwd, -_camUp.dot(_camFwd));
    if (_camUp.lengthSq() < 1e-5) _camUp.set(0, 1, 0).addScaledVector(_camFwd, -_camFwd.y);
    _camUp.normalize();
    _camLook.copy(_eyeW).addScaledVector(_camFwd, 100);
    _camM.lookAt(_eyeW, _camLook, _camUp);
    camera.quaternion.setFromRotationMatrix(_camM);
    camera.up.copy(_camUp);
    // airframe buffet & gun vibration, kept small so the reflector sight stays usable
    const jit = Math.max(game.shake * 0.6, player.stalled ? 0.12 : 0, game.kick * 0.3) * 0.010;
    if (jit > 0.0002) {
      camera.rotateX(rnd(-1, 1) * jit + game.kick * 0.003);
      camera.rotateY(rnd(-1, 1) * jit);
      camera.rotateZ(rnd(-1, 1) * jit * 0.5);
    }
    camera.near = CAM.nearWorld; camera.far = CAM.farWorld;
    camera.fov = CAM.cockpitFov;
    camPos.copy(_eyeW);
    camFovCur = CAM.cockpitFov;
    game.snapCam = false;
  } else {
    if (game.snapCam) {
      camFovCur = CAM.fov;
      camPos.copy(player.pos).addScaledVector(_camFwd, -CAM.back).addScaledVector(_camUp, CAM.up);
      game.snapCam = false;
    } else {
      _camWant.copy(player.pos).addScaledVector(_camFwd, -CAM.back).addScaledVector(_camUp, CAM.up);
      camPos.lerp(_camWant, 1 - Math.exp(-dt * 14));
      camFovCur += (CAM.fov - camFovCur) * (1 - Math.exp(-dt * 6));
    }
    camera.position.copy(camPos);
    const jitter = Math.max(game.shake, player.stalled ? 0.15 : 0, game.kick * 0.32);
    if (jitter > 0.003) {
      camera.position.x += rnd(-1, 1) * jitter * 0.5;
      camera.position.y += rnd(-1, 1) * jitter * 0.5;
      camera.position.z += rnd(-1, 1) * jitter * 0.5;
    }
    _camLook.copy(camera.position).addScaledVector(_camFwd, 120);
    camera.up.copy(_camUp);
    camera.lookAt(_camLook);
    camera.near = CAM.nearWorld; camera.far = CAM.farWorld;
    camera.fov = camFovCur;
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}
/* ===================================================================== HUD */
const el = {};
function bindHud() {
  for (const id of ['alt', 'spd', 'thrbar', 'thrpct', 'gload', 'hullbar', 'hullpct', 'heatbar', 'heatpct',
    'ammo', 'gunrows', 'bandwho', 'bandsub', 'warn', 'arrow', 'vig', 'reticle', 'lock', 'lead',
    'stickmark', 'hitmark', 'paused', 'hint', 'keyhint', 'hud', 'teamMode', 'teamA', 'teamE', 'killfeed']) el[id] = $(id);
}
function buildGunRows(e) {
  el.gunrows.innerHTML = e.rt.rows.map((r) =>
    `<div class="grow"><span>${r.label}</span><b>${r.ammo}</b></div>`).join('');
}

const _hTo = new THREE.Vector3(), _hFwd = new THREE.Vector3(), _hUp = new THREE.Vector3(), _hRight = new THREE.Vector3();
const _hNdc = new THREE.Vector3(), _hLead = new THREE.Vector3(), _hCam = new THREE.Vector3(), _hGun = new THREE.Vector3();
// HUD writes are cached against the last value pushed to the DOM: layout and
// style invalidation only happen when a number, string or class really changes.
function _hc(node) { return node.__hud || (node.__hud = {}); }
function setText(node, s) { const c = _hc(node); if (c.text !== s) { c.text = s; node.textContent = s; } }
function setStyle(node, prop, s) { const c = _hc(node), k = 's:' + prop; if (c[k] !== s) { c[k] = s; node.style[prop] = s; } }
function setCls(node, cls, on) { const c = _hc(node), k = 'c:' + cls; on = !!on; if (c[k] !== on) { c[k] = on; node.classList.toggle(cls, on); } }
function setBar(node, frac) { setStyle(node, 'width', (clamp(frac, 0, 1) * 100).toFixed(1) + '%'); }
function resetHudCache() {
  for (const k in el) { const n = el[k]; if (n && n.__hud) n.__hud = {}; }
  _ammoN = -1; _hitOn = false;
}
let _ammoN = -1, _ammoStr = '0', _hitOn = false, _feedHtml = null, _feedKey = '';
function fmtAmmo(n) {
  n = Math.max(0, Math.round(n));
  if (n !== _ammoN) { _ammoN = n; _ammoStr = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  return _ammoStr;
}

function updateHUD() {
  const T = player.tune, rt = player.rt, W = innerWidth, H = innerHeight;
  setText(el.alt, String(Math.max(0, Math.round(player.pos.y))));
  setText(el.spd, String(Math.round(player.speed * 3.6)));
  setBar(el.thrbar, player.thr);
  setText(el.thrpct, Math.round(player.thr * 100) + '%');
  setText(el.gload, player.gLoad.toFixed(1));

  setBar(el.hullbar, player.hullFrac);
  setText(el.hullpct, String(Math.round(player.hullFrac * 100)));
  setCls(el.hullbar, 'low', player.hullFrac < 0.35);
  setCls(el.hullpct, 'low', player.hullFrac < 0.35);

  setBar(el.heatbar, rt.heat);
  setText(el.heatpct, String(Math.round(rt.heat * 100)));
  const hot = rt.overheated || rt.heat > T.heatWarn;
  setCls(el.heatbar, 'hot', hot);
  setCls(el.heatpct, 'hot', hot);

  setText(el.ammo, fmtAmmo(rt.ammo));
  setCls(el.ammo, 'low', rt.ammo < T.ammo * 0.15);
  for (let i = 0; i < rt.rows.length; i++) {
    const r = rt.rows[i], node = el.gunrows.children[i];
    if (!node) continue;
    const b = node.__b || (node.__b = node.querySelector('b'));
    if (b) setText(b, String(Math.round(r.ammo)));
    setCls(node, 'empty', r.ammo <= 0);
  }

  // ---- team status + kill feed
  let allyAlive = 1, enemyAlive = 0;
  for (const e of allies) if (!e.dead) allyAlive++;
  for (const e of enemies) if (!e.dead) enemyAlive++;
  setText(el.teamMode, game.mode === 'squad' ? 'SCRAMBLE' : 'DUEL');
  setText(el.teamA, 'ALLIES ' + allyAlive + '/' + (allies.length + 1));
  setText(el.teamE, 'HOSTILES ' + enemyAlive + '/' + enemies.length);
  setCls(el.teamA, 'low', allyAlive <= 2 && game.mode === 'squad');
  {
    const live = game.feed.filter((f) => game.time - f.t < 4.6);
    const key = live.map((f) => f.text + (game.time - f.t > 3.4 ? '~' : '')).join('|');
    if (key !== _feedKey) {
      _feedKey = key;
      _feedHtml = live.map((f) => {
        const age = game.time - f.t;
        const op = age > 3.4 ? clamp(1 - (age - 3.4) / 1.2, 0, 1) : 1;
        return '<div class="kf ' + f.side + '" style="opacity:' + op.toFixed(2) + '">' + f.text + '</div>';
      }).join('');
      el.killfeed.innerHTML = _feedHtml;
    }
  }

  // ---- enemy band (the player's current focus target)
  const ht = (game.hudTarget && planeAlive(game.hudTarget)) ? game.hudTarget : pickHudTarget(false);
  const toBot = _hTo.set(0, 0, 0);
  let dist = 99999;
  if (ht) { toBot.subVectors(ht.pos, player.pos); dist = toBot.length(); }
  const fwd = _hFwd.set(0, 0, -1).applyQuaternion(player.quat);
  const up = _hUp.set(0, 1, 0).applyQuaternion(player.quat);
  const right = _hRight.set(1, 0, 0).applyQuaternion(player.quat);
  if (!ht) {
    setText(el.bandwho, 'SECTOR CLEAR');
    setStyle(el.bandwho, 'color', 'var(--dim)');
    setText(el.bandsub, '');
  } else {
    setText(el.bandwho, ht.spec.name.toUpperCase() + ' \u00b7 ' + ht.label.toUpperCase());
    setStyle(el.bandwho, 'color', '');
    const bearing = Math.atan2(toBot.dot(right), toBot.dot(fwd));
    let clock = Math.round(((bearing / TAU) * 12 + 12) % 12);
    if (!clock) clock = 12;
    const range = dist < 1000 ? Math.round(dist) + ' M' : (dist / 1000).toFixed(1) + ' KM';
    setText(el.bandsub, range + ' \u00b7 ' + clock + " O'C " + (toBot.dot(up) > 0 ? 'HIGH' : 'LOW'));
  }

  // ---- third-person sight, target bracket, lead pip
  const camDirFwd = ht ? _hCam.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(toBot) > 0 : false;
  const ndc = ht ? _hNdc.copy(ht.pos).project(camera) : _hNdc.set(2, 2, 0);
  const onScreen = !!ht && camDirFwd && Math.abs(ndc.x) < 0.97 && Math.abs(ndc.y) < 0.97 && ndc.z < 1;

  if (ht && dist < 2400 && onScreen) {
    const s = clamp(1500 / Math.max(1, dist), 0.55, 1.4);
    setStyle(el.lock, 'left', ((ndc.x * 0.5 + 0.5) * W) + 'px');
    setStyle(el.lock, 'top', ((-ndc.y * 0.5 + 0.5) * H) + 'px');
    setStyle(el.lock, 'transform', 'translate(-50%,-50%) scale(' + s.toFixed(2) + ')');
    setStyle(el.lock, 'opacity', '0.82');
  } else {
    setStyle(el.lock, 'opacity', '0');
  }

  if (ht && camDirFwd && dist < player.tune.muzzle * 1.35) {
    // exact lead for the round the guns actually fire: it leaves at muzzle
    // speed (no inherited aircraft velocity) and drops under gravity, so the
    // intercept time solves |rel + v t| = muzzle * t and the aim point is
    // raised by the drop over that flight
    const mz = player.tune.muzzle;
    const rv = toBot.dot(ht.vel);
    const qa = Math.max(1, mz * mz - ht.vel.lengthSq());
    const tt = (rv + Math.sqrt(Math.max(0, rv * rv + qa * toBot.lengthSq()))) / qa;
    _hLead.copy(ht.pos).addScaledVector(ht.vel, tt);
    _hLead.y += 0.5 * 4.2 * tt * tt;
    const ln = _hNdc.copy(_hLead).project(camera);
    if (Math.abs(ln.x) < 1 && Math.abs(ln.y) < 1 && ln.z < 1) {
      setStyle(el.lead, 'left', ((ln.x * 0.5 + 0.5) * W) + 'px');
      setStyle(el.lead, 'top', ((-ln.y * 0.5 + 0.5) * H) + 'px');
      setStyle(el.lead, 'opacity', '0.85');
    } else {
      setStyle(el.lead, 'opacity', '0');
    }
  } else {
    setStyle(el.lead, 'opacity', '0');
  }

  // gun-line sight: the reticle and the hit ticks sit where the nose (gun
  // line) actually points, so the sight visibly converges onto the pointer
  // drawn at the depth of the aim point, so with the nose on the pointer the
  // sight sits exactly under the pointer circle (no perspective offset)
  _hGun.copy(player.pos).addScaledVector(fwd, game.aimDist || 650).project(camera);
  let gx = (_hGun.x * 0.5 + 0.5) * W, gy = (-_hGun.y * 0.5 + 0.5) * H;
  if (!isFinite(gx) || !isFinite(gy) || _hGun.z > 1) { gx = W / 2; gy = H / 2; }
  gx = clamp(gx, 22, W - 22); gy = clamp(gy, 22, H - 22);
  const gxs = gx.toFixed(1) + 'px', gys = gy.toFixed(1) + 'px';
  setStyle(el.reticle, 'left', gxs);
  setStyle(el.reticle, 'top', gys);
  setStyle(el.hitmark, 'left', gxs);
  setStyle(el.hitmark, 'top', gys);
  setCls(el.reticle, 'hot', rt.overheated);
  setCls(el.reticle, 'warm', !rt.overheated && rt.heat > T.heatWarn);
  setStyle(el.reticle, 'transform', 'translate(-50%,-50%) scale(' + (1 + game.kick * 0.16).toFixed(3) + ')');

  // ---- warnings
  let warn = '', red = false;
  if (player.pos.y < 360 && player.vel.y < -10) { warn = 'PULL UP'; red = true; }
  else if (player.stalled) warn = 'STALL';
  else if (rt.overheated) { warn = 'GUNS HOT'; red = true; }
  else if (rt.heat > T.heatWarn) warn = 'GUNS HOT';
  if (warn !== game.lastWarnText) {
    game.lastWarnText = warn;
    setText(el.warn, warn);
    if (warn === 'PULL UP' || warn === 'STALL') { game.lastWarn = game.time; SFX.warn(); }
  } else if ((warn === 'PULL UP' || warn === 'STALL') && game.time - game.lastWarn > 1.5) {
    game.lastWarn = game.time; SFX.warn();
  }
  setCls(el.warn, 'on', !!warn);
  setCls(el.warn, 'red', red);

  // ---- off-screen enemy arrow
  if (ht && !onScreen) {
    const camSpace = _hCam.copy(ht.pos).applyMatrix4(camera.matrixWorldInverse);
    const inFront = camSpace.z < 0;
    let dx, dy;
    if (inFront) { dx = ndc.x; dy = -ndc.y; }
    else {
      // bandit behind the view: point down at the six o'clock rim, leaning
      // toward the side he is on so it reads "he is behind you, break that way"
      const lean = camSpace.x / (Math.abs(camSpace.x) + Math.abs(camSpace.z) + 1);
      dx = clamp(lean, -0.7, 0.7); dy = 0.9;
    }
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const R = Math.min(W, H) * 0.36;
    setStyle(el.arrow, 'left', (W / 2 + dx * R) + 'px');
    setStyle(el.arrow, 'top', (H / 2 + dy * R) + 'px');
    setStyle(el.arrow, 'transform', 'translate(-50%,-50%) rotate(' + Math.atan2(dx, -dy).toFixed(3) + 'rad)');
    setStyle(el.arrow, 'opacity', '0.85');
  } else {
    setStyle(el.arrow, 'opacity', '0');
  }

  // ---- aim pointer (Enlisted-style white circle; no gate, no tether line)
  const R = gateRadius();
  setStyle(el.stickmark, 'left', (W / 2 + aim.x * R) + 'px');
  setStyle(el.stickmark, 'top', (H / 2 - aim.y * R) + 'px');
  setCls(el.stickmark, 'edge', Math.hypot(aim.x, aim.y) > 0.95);

  // ---- hit marker
  const age = game.time - game.hitT, kAge = game.time - game.hitKillT;
  const showK = game.hitKill && kAge < 0.65;
  const showH = age < 0.30;
  if (showK || showH) {
    const a = showK ? kAge : age, dur = showK ? 0.65 : 0.30;
    const t = clamp(a / dur, 0, 1);
    const pop = 1 + 0.55 * (1 - Math.exp(-a * 50)) * (1 - t * 0.5);
    const sc = pop * (showK ? 1.32 : 0.86 + game.hitMag * 0.32);
    setStyle(el.hitmark, 'opacity', String((1 - t * t).toFixed(3)));
    setStyle(el.hitmark, 'transform', 'translate(-50%,-50%) scale(' + sc.toFixed(3) + ') rotate(' + (showK ? '45deg' : '0deg') + ')');
    if (!_hitOn) { _hitOn = true; setCls(el.hitmark, 'on', true); }
    setCls(el.hitmark, 'kill', showK);
    setCls(el.hitmark, 'heavy', game.hitHeavy && !showK);
  } else if (_hitOn) {
    _hitOn = false;
    setCls(el.hitmark, 'on', false);
    setCls(el.hitmark, 'kill', false);
    setCls(el.hitmark, 'heavy', false);
    setStyle(el.hitmark, 'opacity', '0');
  }

  setStyle(el.vig, 'opacity', String(clamp(game.vig * 0.68 + (1 - player.hullFrac) * 0.26, 0, 0.9).toFixed(3)));
  setCls(el.hint, 'hidden', document.pointerLockElement === renderer.domElement || game.lockFallback || game.paused);
  setStyle(el.keyhint, 'opacity', (game.time < 9 || game.view === 'cockpit') ? '0.62' : '0.26');
}

/* ================================================================= briefing */
function specRows(spec) {
  return [
    ['TOP SPEED', Math.round(spec.topSpeed * 3.6) + ' KM/H'],
    ['ENGINE', powerHp(spec).toLocaleString('en-US') + ' HP'],
    ['LOADED', spec.mass.toLocaleString('en-US') + ' KG'],
    ['WING', spec.span.toFixed(2) + ' M'],
  ].map(([k, v]) => `<div class="krow"><span class="k">${k}</span><span class="dots"></span><span class="v">${v}</span></div>`).join('');
}
function gunLines(spec) {
  return spec.guns.map((g) => {
    const d = GUNS[g.gun];
    return `<div class="gline"><span class="gn">${g.count} \u00d7 ${d.name}</span><span class="dots"></span><span class="gv">${g.ammo} RDS</span></div>`;
  }).join('');
}

function renderEnemyLine() {
  const foe = PLANES[game.enemy];
  $('e-line').textContent = foe.pilot + ' \u00b7 ' + foe.role + ' \u00b7 ' +
    foe.guns.map((g) => (g.count > 1 ? g.count + ' \u00d7 ' : '') + GUNS[g.gun].name).join(' + ');
}

function renderBrief() {
  const tabs = $('tabs'), cards = $('cards'), sel = $('enemy');
  tabs.innerHTML = NATION_ORDER.map((n) =>
    `<button type="button" class="tab${n === game.nation ? ' on' : ''}" data-nation="${n}">${NATIONS[n].tab}</button>`).join('');
  cards.innerHTML = planesOf(game.nation).map((p) =>
    `<button type="button" class="card${p.id === game.selected ? ' on' : ''}" data-plane="${p.id}">` +
    `<span class="cname">${p.name}</span><span class="cmeta">${p.role.toUpperCase()} \u00b7 ${p.year}</span></button>`).join('');
  const p = PLANES[game.selected];
  $('d-name').textContent = p.full;
  $('d-role').textContent = NATIONS[p.nation].operator + ' \u00b7 ' + p.year;
  $('d-specs').innerHTML = specRows(p);
  $('d-guns').innerHTML = gunLines(p);
  sel.innerHTML = NATION_ORDER.map((n) => {
    const opts = planesOf(n).filter((x) => x.id !== game.selected);
    if (!opts.length) return '';
    return `<optgroup label="${NATIONS[n].name}">` + opts.map((x) =>
      `<option value="${x.id}"${x.id === game.enemy ? ' selected' : ''}>${x.name} \u2014 ${x.pilot}</option>`).join('') + '</optgroup>';
  }).join('');
  sel.value = game.enemy;
  renderEnemyLine();
  $('modes').innerHTML =
    `<button type="button" class="mode${game.mode === 'duel' ? ' on' : ''}" data-mode="duel">DUEL <span>1 v 1</span></button>` +
    `<button type="button" class="mode${game.mode === 'squad' ? ' on' : ''}" data-mode="squad">SCRAMBLE <span>4 v 8</span></button>`;
  $('mode-line').textContent = game.mode === 'squad'
    ? 'You lead three wingmen (Blue section) against eight hostile fighters. Blue tracers are friendly, orange are hostile.'
    : 'A single opposing ace, one on one. Pick your opening and win the duel.';
}

function refreshBriefScene() {
  setEntityMesh(player, PLANES[game.selected]);
  setCockpit(PLANES[game.selected], player.tune);
  player.cockpitSpec = game.selected;
  player.cockpit.group.visible = false;
  player.cockpit.markDirty();
  placeBody(player, _tmpA.set(0, 1400, -3000), FWD, 152, 0.8);
  player.mesh.visible = true;
  setActiveSquad();
  for (const e of enemyPool.concat(allyPool)) {
    if (e.mesh) e.mesh.visible = false;
    e.dead = true; e.gone = true; e.pilot = null;
  }
}

function selectPlane(id) {
  if (!PLANES[id] || game.phase !== 'brief') return;
  game.selected = id;
  game.nation = PLANES[id].nation;
  if (game.enemy === id) game.enemy = RIVALS[id] || opponentOrder(id)[0];
  refreshBriefScene();
  renderBrief();
}
function setEnemy(id) {
  if (!PLANES[id] || id === game.selected) return;
  game.enemy = id;
  if (game.phase === 'brief') renderBrief();
}
function setMode(m) {
  if (m !== 'duel' && m !== 'squad') return;
  game.mode = m;
  if (game.phase === 'brief') renderBrief();
}

$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (!b || game.phase !== 'brief') return;
  const n = b.dataset.nation;
  const first = planesOf(n)[0];
  if (first) selectPlane(first.id);
  if (b.blur) b.blur();
});
$('cards').addEventListener('click', (e) => {
  const b = e.target.closest('.card');
  if (!b || game.phase !== 'brief') return;
  selectPlane(b.dataset.plane);
  if (b.blur) b.blur();
});
$('enemy').addEventListener('change', (e) => {
  if (game.phase !== 'brief') return;
  setEnemy(e.target.value);
});
$('modes').addEventListener('click', (e) => {
  const b = e.target.closest('.mode');
  if (!b || game.phase !== 'brief') return;
  setMode(b.dataset.mode);
  if (b.blur) b.blur();
});

/* ================================================================== world */
let last = performance.now();
let worldT = 0;
function updateWorld(dt) {
  worldT += dt;
  for (const s of world.ships) s.group.position.y = s.baseY + Math.sin(worldT * 0.5 + s.phase) * 0.45;
}

addEventListener('contextmenu', (e) => { if (game.phase === 'fly') e.preventDefault(); });
addEventListener('resize', () => {
  applyResolution();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// Two-pass draw: the world (layer 0) at 1 m..70 km, then — in cockpit view —
// a depth clear and the cockpit shell + reticle (layer 1) at 0.035..80 m. This
// replaces the per-fragment gl_FragDepth writes of a logarithmic depth buffer
// while keeping better depth precision in both views.
function renderScene() {
  world.sky.position.copy(camera.position);
  camera.layers.set(0);
  renderer.autoClear = true;
  renderer.render(scene, camera);
  const showCockpit = game.phase === 'fly' && game.view === 'cockpit' && !player.dead && !player.gone;
  if (showCockpit) {
    const n = camera.near, f = camera.far;
    // three.js force-clears the colour buffer when the scene has a Color
    // background, even with autoClear = false: null it for the second pass so
    // the world pass (sky, sea, bandits) stays on screen behind the cockpit.
    const bg = scene.background;
    scene.background = null;
    renderer.autoClear = false;
    renderer.clearDepth();
    camera.layers.set(1);
    camera.near = CAM.cockpitNear; camera.far = CAM.cockpitFar;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    scene.background = bg;
    renderer.autoClear = true;
    camera.layers.set(0);
    camera.near = n; camera.far = f;
    camera.updateProjectionMatrix();
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, Math.max(0.0005, rawDt));
  last = now;
  tuneResolution(rawDt, now);
  game.frames++;
  if (game.phase === 'brief') {
    updateBriefCam(dt);
  } else if (game.phase === 'fly') {
    if (!game.paused) updateFly(dt);
  } else if (game.phase === 'over') {
    updateDeathCam(dt);
    if (!game.endShown && performance.now() >= game.endAt) showEndSheet();
  }
  updateWorld(dt);
  renderScene();
}

/* ===================================================================== API */
function apiHit(target, dmg, gunId, src) {
  const other = src || (target.team === 'enemy' ? player : (enemies.find(planeAlive) || bot));
  const g = other.tune.guns.find((x) => x.id === gunId);
  const gun = g ? { id: g.id, name: g.name, kind: g.kind, dmg: dmg || g.dmg, cal: g.cal }
    : { id: gunId || 'test', name: 'test', kind: (dmg || 5) >= 10 ? 'heavy' : 'mg', dmg: dmg || 5, cal: 12.7 };
  hitPlane(target, target.pos.clone(), gun, other);
}

window.__df = {
  THREE, scene, camera, renderer, player, game, pools, world, keys, aim, mouse,
  PLANES, PLANE_ORDER, GUNS, NATIONS, AI, SFX, Fl, models, AI_: AI,
  enemyPool, allyPool,
  get enemies() { return enemies; }, get allies() { return allies; }, get bot() { return bot; },
  setMode,
  start: startGame, restart: startGame, pause: pauseGame, resume: resumeGame, brief: enterBrief,
  toggleView, selectPlane, setEnemy, render: renderScene, res: RES,
  setRenderScale(v) { RES.auto = false; RES.scale = clamp(+v || 1, 0.25, 1); applyResolution(); },
  autoScale(on) {
    RES.auto = on !== false; RES.windowStart = 0; RES.sum = 0; RES.frames = 0;
    RES.minMs = Infinity; RES.bad = 0; RES.good = 0; RES.stepT = -1e9;
  },
  forceOpening(p) { game.forceOpening = p; },
  setAim(x, y) { aim.x = clamp(x, -1, 1); aim.y = clamp(y, -1, 1); aimSm.x = aim.x; aimSm.y = aim.y; },
  setFire(v) { mouse.fire = !!v; },
  setKey(code, on) { keys[code] = !!on; },
  hitBot(dmg, gunId) { apiHit(bot, dmg, gunId); },
  hitPlayer(dmg, gunId) { apiHit(player, dmg, gunId); },
  hitEntity(target, dmg, gunId, src) { apiHit(target, dmg, gunId, src); },
  markDirty() { if (player.cockpit) player.cockpit.markDirty(); },
  step(dt, n) {
    const k = n || 1;
    for (let i = 0; i < k; i++) { if (game.phase === 'fly' && !game.paused) updateFly(dt || 1 / 60); else break; }
    return game.phase;
  },
  info() {
    const r1 = (v, d = 2) => +v.toFixed(d);
    const brief = (e) => ({
      label: e.label, team: e.team, id: e.spec.id, dead: e.dead, gone: e.gone, hull: r1(e.hull, 1),
      x: r1(e.pos.x), y: r1(e.pos.y), z: r1(e.pos.z), target: e.pilot && e.pilot.target ? e.pilot.target.label : null,
      state: e.pilot ? e.pilot.state : '', fire: !!(e.pilot && e.pilot.fire),
    });
    return {
      phase: game.phase, paused: game.paused, view: game.view, mode: game.mode, time: r1(game.time),
      win: game.win, why: game.why, opening: game.opening, openingLabel: game.openingLabel,
      endShown: game.endShown, rounds: game.rounds, hits: game.hits, taken: game.taken, botShots: game.botShots,
      kills: game.kills, allyKills: game.allyKills, enemyKills: game.enemyKills,
      allyAlive: game.mode === 'squad' ? 1 + allies.filter(planeAlive).length : 1,
      enemyAlive: enemies.filter(planeAlive).length,
      squad: { allies: allies.map(brief), enemies: enemies.map(brief) },
      player: {
        id: player.spec.id, x: r1(player.pos.x), y: r1(player.pos.y), z: r1(player.pos.z),
        speed: r1(player.speed), hdg: r1(player.hdg, 3), bank: r1(player.bank, 3), pitch: r1(player.pitch, 3),
        gamma: r1(player.gamma, 3), thr: r1(player.thr), hull: r1(player.hull, 1), heat: r1(player.rt.heat, 3),
        ammo: player.rt.ammo, g: r1(player.gLoad), alpha: r1(player.alpha, 4), beta: r1(player.beta, 3),
        stalled: player.stalled, dead: player.dead, gone: player.gone,
        rollRate: r1(player.rates.roll), pitchRate: r1(player.rates.pitch),
      },
      bot: {
        id: bot.spec.id, x: r1(bot.pos.x), y: r1(bot.pos.y), z: r1(bot.pos.z),
        speed: r1(bot.speed), hdg: r1(bot.hdg, 3), bank: r1(bot.bank, 3), pitch: r1(bot.pitch, 3),
        hull: r1(bot.hull, 1), heat: r1(bot.rt.heat, 3), ammo: bot.rt.ammo, dead: bot.dead,
        state: bot.pilot ? bot.pilot.state : '', fire: !!(bot.pilot && bot.pilot.fire),
        dist: r1(bot.pos.distanceTo(player.pos), 1), g: r1(bot.gLoad), sixDot: bot.pilot ? r1(bot.pilot.sixDot, 2) : 0,
      },
      aim: { x: r1(aim.x, 3), y: r1(aim.y, 3) },
      locked: document.pointerLockElement === renderer.domElement,
      frames: game.frames, calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
      renderScale: r1(RES.scale, 2), renderPx: [renderer.domElement.width, renderer.domElement.height],
      pixelRatio: r1(renderer.getPixelRatio(), 2), resChanges: RES.changes,
    };
  },
};

bindHud();
enterBrief();
requestAnimationFrame((t) => { last = t; frame(t); });

