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
import { createNet, makeRoomCode, normRoomCode, callsignFor } from './df-mp.js';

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
const { SFX, buildWorld, makePools, emitSmoke, updateSmokes, burstSparks, updateSparks, spawnDebris, updateDebris } = createWorldKit(THREE);
const AI = createAI(THREE);

const WORLD = { sea: 0, ceiling: 5200, convergence: 250 };
const CAM = {
  back: 13.6, up: 3.7, fov: 60, stab: 1.0, stabRate: 11,
  cockpitFov: 74, cursorR: 0.20, mouseGain: 1.3, dead: 0.018,
  // hold right mouse button for a slight focus zoom (not a recenter)
  zoomFov: 0.80,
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

const IS_TOUCH = (() => {
  try {
    return matchMedia('(pointer: coarse)').matches ||
      (('ontouchstart' in window) && navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
  } catch { return false; }
})();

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
  // phones with 3x panels get 1.5x so the frame rate stays smooth; the adaptive
  // scaler still climbs back to native on fast desktops.
  max: Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.5 : 2),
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
pools.ground = (x, y, z) => {
  if (y > 360) return false;
  for (const c of world.colliders) {
    if (Math.abs(x - c.x) < c.hx && Math.abs(z - c.z) < c.hz && y < c.top + 2) return true;
  }
  return false;
};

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
  touch: IS_TOUCH, compAlert: '', compAlertT: -9,
  // multiplayer squadron dogfight (room) session
  mp: false, mpRespawnAt: 0,
};
const SQUAD = { allies: 3, enemies: 8 };
const ALLY_NAMES = ['Blue Two', 'Blue Three', 'Blue Four'];

const keys = Object.create(null);
const aim = { x: 0, y: 0 };
const aimSm = { x: 0, y: 0 };
const mouse = { fire: false, zoom: false };
let zoomSm = 1;

// pointer travel radius in screen pixels: the circle edge is the aim ray at
// tan(aimAngle) off the view axis, so the projected aim point lands exactly
// under the circle at the pointer position in both chase and cockpit views
const gateRadius = () => {
  const base = game.view === 'cockpit' && game.phase === 'fly' ? CAM.cockpitFov : CAM.fov;
  const fov = base * zoomSm;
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
    const row = { g, barrels: [], ammo: g.ammo, max: g.ammo, label: gunLabel(g), jammed: false };
    for (let i = 0; i < g.count; i++) {
      const b = { g, x: g.x[i] || 0, y: g.y || 0, ammo: per, max: per, cd: 0, row, jam: false };
      barrels.push(b); row.barrels.push(b);
    }
    rows.push(row);
  }
  return { barrels, rows, heat: 0, overheated: false, heatWarned: false, ammo: T.ammo, total: T.ammo, rounds: 0, jammed: false };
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
    for (const b of row.barrels) if (!b.jam) a += b.ammo;
    row.ammo = Math.max(0, Math.floor(a + 1e-6));
  }
  rt.ammo = rt.jammed ? 0 : rt.rows.reduce((s, r) => s + r.ammo, 0);
}

function makeEntity(spec, isBot, team, label) {
  const T = tuneFor(spec);
  const e = Object.assign(newBody(), {
    isBot, team: team || (isBot ? 'enemy' : 'ally'), label: label || spec.pilot,
    spec, tune: T, tuneEff: null, mesh: null, cockpit: null, slot: 0,
    dead: false, gone: false, splashed: false, dyingT: 0,
    hull: T.hull, hullMax: T.hull, hullFrac: 1,
    propSpin: Math.random() * 6, smokeT: 0, eye: [0, 0.7, 0.05],
    rt: makeGunState(T), pilot: null, fire: false,
    comp: null, compState: null, wingLost: 0, wreck: null, deathCause: '', aimErrMul: 1,
    net: false, peerId: '', marker: null, inactive: false, netCreditDone: false,
  });
  makeComponents(e);
  return e;
}

/* ------------------------------------------------------- component damage */
// Each airframe carries its own set of subsystems. Rounds that strike the
// aircraft are assigned to the engine, oil/coolant systems, fuel tanks,
// wings, tail, pilot or guns by hit location; damage there degrades the
// effective flight model / armament instead of only subtracting a hull bar.
const COMP_ORDER = ['engine', 'oil', 'coolant', 'fuel', 'wingL', 'wingR', 'tail', 'pilot', 'guns'];
const COMP_NAMES = {
  engine: 'ENGINE', oil: 'OIL', coolant: 'COOLANT', fuel: 'FUEL',
  wingL: 'WING L', wingR: 'WING R', tail: 'TAIL', pilot: 'PILOT', guns: 'GUNS',
};
function makeComponents(e) {
  const h = e.tune.hull;
  const maxes = {
    engine: 0.50, oil: 0.30, coolant: 0.30, fuel: 0.40,
    wingL: 0.58, wingR: 0.58, tail: 0.45, pilot: 0.34, guns: 0.38,
  };
  const c = {}, st = {};
  for (const id of COMP_ORDER) {
    const mx = Math.max(1, h * maxes[id]);
    c[id] = { hp: mx, max: mx };
    st[id] = 'ok';
  }
  e.comp = c;
  e.compState = st;
  e.tuneEff = null;
  e.fire = false; e.wingLost = 0; e.aimErrMul = 1; e.wreck = null;
}
function compFrac(e, id) {
  const c = e.comp && e.comp[id];
  return c ? clamp(c.hp / c.max, 0, 1) : 1;
}
function stateOfFrac(f) {
  return f <= 0.001 ? 'crit' : f < 0.32 ? 'heavy' : f < 0.62 ? 'light' : 'ok';
}
const _qInv = new THREE.Quaternion(), _hitLoc = new THREE.Vector3();
// Classify a round's impact point (world) in the target's own frame.
function pickComponent(target, pos) {
  _hitLoc.copy(pos).sub(target.pos).applyQuaternion(_qInv.copy(target.quat).invert());
  const halfSpan = Math.max(3, target.tune.span * 0.5);
  const halfLen = Math.max(4, target.tune.spec.length * 0.5);
  let nx = _hitLoc.x / halfSpan, nz = _hitLoc.z / halfLen;
  if (Math.hypot(nx, nz) < 0.09) {
    // centre / API test hit: scatter across the airframe like a burst
    const r = Math.random();
    if (r < 0.20) { nx = -0.65; nz = 0.05; }
    else if (r < 0.40) { nx = 0.65; nz = 0.05; }
    else if (r < 0.56) { nx = 0; nz = -0.55; }
    else if (r < 0.69) { nx = 0.15; nz = 0.5; }
    else if (r < 0.79) { nx = 0; nz = 0.14; }
    else if (r < 0.87) { nx = -0.05; nz = -0.12; }
    else if (r < 0.91) { nx = 0.05; nz = -0.3; }
    else if (r < 0.95) { nx = 0.1; nz = -0.24; }
    else { nx = 0.9; nz = -0.15; }
  }
  if (Math.abs(nx) > 0.34 && nz < 0.42) {
    if (nz > 0.34 && Math.abs(nx) < 0.62) return 'tail';
    return nx < 0 ? 'wingL' : 'wingR';
  }
  if (nz > 0.38) return 'tail';
  if (nz < -0.26) {
    if (Math.abs(nx) > 0.42) return 'guns';
    const r = Math.random();
    return r < 0.68 ? 'engine' : r < 0.86 ? 'oil' : 'coolant';
  }
  if (nz > -0.18 && nz < 0.13 && Math.abs(nx) < 0.22) {
    const r = Math.random();
    if (r < 0.55) return 'pilot';
    if (r < 0.75) return 'guns';
    if (r < 0.9) return 'coolant';
    return 'fuel';
  }
  if (nz >= 0.13) {
    const r = Math.random();
    return r < 0.62 ? 'fuel' : r < 0.82 ? 'tail' : 'pilot';
  }
  const r = Math.random();
  return r < 0.45 ? 'oil' : r < 0.7 ? 'coolant' : r < 0.85 ? 'engine' : 'guns';
}

// Recompute the damaged aircraft's effective tune (cached until the next hit).
function effTune(e) {
  if (e.tuneEff) return e.tuneEff;
  const T = e.tune;
  const fE = compFrac(e, 'engine'), fO = compFrac(e, 'oil'), fC = compFrac(e, 'coolant'), fF = compFrac(e, 'fuel');
  const fL = compFrac(e, 'wingL'), fR = compFrac(e, 'wingR'), fT = compFrac(e, 'tail'), fP = compFrac(e, 'pilot');
  const lube = 0.42 + 0.58 * fO;            // oil starvation
  const cool = 0.52 + 0.48 * fC;            // coolant loss / overheating
  const fuel = 0.55 + 0.45 * fF;            // fuel starvation / leaks
  const eng = (0.10 + 0.90 * fE) * lube * cool * fuel;
  const blades = fE <= 0.001 ? 0.55 : 1;    // dead engine: windmilling prop drag
  const wingsSum = fL + fR;
  const rollMul = (0.40 + 0.30 * wingsSum) * blades;
  const pitchMul = (0.42 + 0.29 * wingsSum) * (0.42 + 0.58 * fT);
  const yawMul = (0.52 + 0.24 * wingsSum) * (0.34 + 0.66 * fT);
  const dragMul = 1 + 0.85 * ((1 - fL) + (1 - fR)) + 0.35 * (1 - fT) + 0.45 * (1 - fE) + 0.30 * (1 - fC);
  const gMul = (0.60 + 0.40 * Math.min(fL, fR)) * (0.72 + 0.28 * fP);
  const E = Object.assign({}, T, {
    power: T.power * eng,
    staticThrust: T.staticThrust * Math.sqrt(eng),
    CD0: T.CD0 * dragMul,
    fcs: Object.assign({}, T.fcs, {
      gLimit: T.fcs.gLimit * gMul,
      gNeg: T.fcs.gNeg * (0.7 + 0.3 * Math.min(fL, fR)),
      clProtect: T.fcs.clProtect * (0.74 + 0.26 * Math.min(fL, fR)),
      roll: Object.assign({}, T.fcs.roll, { rateMax: T.fcs.roll.rateMax * rollMul }),
      pitch: Object.assign({}, T.fcs.pitch, { rateMax: T.fcs.pitch.rateMax * pitchMul }),
      yaw: Object.assign({}, T.fcs.yaw, { rateMax: T.fcs.yaw.rateMax * yawMul }),
      pursuit: Object.assign({}, T.fcs.pursuit, {
        nFloor: T.fcs.pursuit.nFloor * (0.45 + 0.55 * Math.min(fL, fR)),
        gammaRateMax: T.fcs.pitch.gammaRateMax * pitchMul,
        gammaRateDown: T.fcs.pitch.gammaRateDown * pitchMul,
      }),
    }),
  });
  e.tuneEff = E;
  return E;
}

// Apply the state transition after a component is hit: invalidates the
// effective tune, jams damaged guns, lights engine fires, raises HUD alerts.
function applyComponentState(e, init) {
  if (!e.comp || !e.compState) return;
  const prev = e.compState;
  let alert = '';
  for (const id of COMP_ORDER) {
    const st = stateOfFrac(compFrac(e, id));
    if (!init && st !== prev[id] && (st === 'heavy' || st === 'crit') && e === player) {
      alert = COMP_NAMES[id] + (st === 'crit' ? ' LOST' : ' HIT');
    }
    prev[id] = st;
  }
  e.tuneEff = null;
  const gFrac = compFrac(e, 'guns');
  if (e.rt) {
    e.rt.jammed = gFrac <= 0.001;
    const n = e.rt.barrels.length;
    const half = gFrac < 0.5 && n > 1;
    for (let i = 0; i < n; i++) e.rt.barrels[i].jam = e.rt.jammed || (half && (i % 2 === 1));
    for (const row of e.rt.rows) {
      row.jammed = e.rt.jammed || (row.barrels.length > 0 && row.barrels.every((b) => b.jam));
    }
    syncGunRows(e.rt);
  }
  e.aimErrMul = 1 + 1.1 * (1 - compFrac(e, 'pilot'));
  if (compFrac(e, 'engine') <= 0.001) e.fire = true;
  if (alert && !init) { game.compAlert = alert; game.compAlertT = game.time; }
}

// Asymmetric wing damage: the heavier-damaged wing drops, nudging the
// airframe into a roll toward the damaged side (applied outside stepFlight).
function applyDamageEffects(e, dt) {
  if (!e.comp) return;
  const bias = compFrac(e, 'wingR') - compFrac(e, 'wingL');
  if (Math.abs(bias) > 0.03) {
    e.quat.multiply(_qRoll.setFromAxisAngle(ROLL_AXIS, bias * 0.62 * dt));
    e.quat.multiply(_qStall.setFromAxisAngle(Y_AXIS, -bias * 0.14 * dt));
    e.quat.normalize();
  }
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
  if (game.mp) {
    // room skirmish: every connected pilot is a hostile, no bots on the board
    enemies = netList; allies = []; bot = netList[0] || enemyPool[0];
    for (const e of enemyPool) e.active = false;
    for (const e of allyPool) e.active = false;
    game.hudTarget = null; game.focus = null;
    return;
  }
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
/* --------------------------------------------------------- gyro / touch */
const gy = {
  on: false, have: false, beta: 0, gamma: 0, bx: 0, by: 0, baseSet: false,
  sens: 2.45, dead: 0.05, touchId: null, lx: 0, ly: 0, listening: false, err: '', forceAngle: null,
};
let touchFire = 0;
function gyroAngle() {
  let a = 0;
  try {
    if (screen.orientation && typeof screen.orientation.angle === 'number') a = screen.orientation.angle;
    else if (typeof window.orientation === 'number') a = window.orientation;
  } catch {}
  return a * Math.PI / 180;
}
function gyroSteer(beta, gamma, angleDeg) {
  const th = (angleDeg != null ? angleDeg : gy.forceAngle != null ? gy.forceAngle : null) == null
    ? gyroAngle() : (angleDeg != null ? angleDeg : gy.forceAngle) * Math.PI / 180;
  const br = beta * Math.PI / 180, gr = gamma * Math.PI / 180;
  const cb = Math.cos(br), sb = Math.sin(br), sg = Math.sin(gr);
  // world-up expressed in the handset's own axes (Z-X'-Y'' order)
  const ux = -cb * sg, uy = sb;
  const c = Math.cos(th), s = Math.sin(th);
  const upR = ux * c - uy * s;
  const upU = ux * s + uy * c;
  if (!gy.baseSet) { gy.bx = upR; gy.by = upU; gy.baseSet = true; }
  const dz = (v) => {
    const a = Math.abs(v);
    return a <= gy.dead ? 0 : Math.sign(v) * Math.min(1, (a - gy.dead) / (1 - gy.dead));
  };
  return { x: dz(-(upR - gy.bx) * gy.sens), y: dz((upU - gy.by) * gy.sens) };
}
function onOrient(e) {
  if (e.beta == null || e.gamma == null) return;
  gy.beta = e.beta; gy.gamma = e.gamma; gy.have = true;
}
function updTouchUI() {
  if (!game.touch) return;
  const on = gy.on && gy.have;
  document.body.classList.toggle('gyro-on', on);
  if (el['tb-gyro']) setText(el['tb-gyro'], on ? 'GYRO \u2713' : (gy.err || 'GYRO'));
  if (el['t-hint']) setText(el['t-hint'], on ? 'TILT PHONE TO STEER \u00b7 HOLD SCREEN TO FIRE' : 'DRAG TO STEER & FIRE \u00b7 TAP GYRO TO TILT-STEER');
  if (el['tb-gyro']) setCls(el['tb-gyro'], 'on', on);
}
async function enableGyro() {
  if (!('DeviceOrientationEvent' in window)) { gy.on = false; gy.err = 'NO GYRO'; updTouchUI(); return false; }
  try {
    const D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') {
      const r = await D.requestPermission();
      if (r !== 'granted') { gy.on = false; gy.err = 'GYRO OFF'; updTouchUI(); return false; }
    }
  } catch { gy.on = false; gy.err = 'GYRO OFF'; updTouchUI(); return false; }
  if (!gy.listening) { addEventListener('deviceorientation', onOrient); gy.listening = true; }
  gy.on = true; gy.have = false; gy.baseSet = false; gy.err = '';
  updTouchUI();
  return true;
}
function gyroTap() {
  if (gy.on) { gy.baseSet = false; gy.have = false; gy.err = ''; updTouchUI(); return; }
  enableGyro();
}
function recalibrateGyro() { gy.baseSet = false; }

function requestLock() {
  if (game.touch) return;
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
  mouse.fire = false; mouse.zoom = false; touchFire = 0;
  for (const k in keys) keys[k] = false;
  const p2 = $('paused').querySelector('.p2');
  if (p2) p2.innerHTML = game.touch
    ? '<b>II</b> RESUMES &middot; <b>GYRO</b> RE-CENTRES'
    : '<b>CLICK</b> OR <b>P</b> TO RESUME &middot; <b>RIGHT MOUSE</b> ZOOMS';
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
  gy.baseSet = false;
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
  if (e.code === 'Enter') {
    e.preventDefault();
    if (game.phase === 'brief') { if (document.activeElement !== el.room) startGame(); }
    else if (game.phase === 'over' && game.endShown) { if (game.mp) mpRespawnPlayer(); else startGame(); }
    else if (game.paused) resumeGame();
  }
  if (e.code === 'KeyB' && game.phase === 'over' && game.endShown) enterBrief();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

renderer.domElement.addEventListener('mousedown', (e) => {
  if (game.touch) return;
  if (game.phase === 'fly' && game.paused) { resumeGame(); return; }
  if (game.phase !== 'fly' || game.paused) return;
  const locked = document.pointerLockElement === renderer.domElement || game.lockFallback;
  if (!locked) { requestLock(); return; }
  if (document.pointerLockElement !== renderer.domElement) requestLock();
  e.preventDefault();
  if (e.button === 0) mouse.fire = true;
  else if (e.button === 2) mouse.zoom = true;
});
addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.fire = false;
  else if (e.button === 2) mouse.zoom = false;
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('wheel', (e) => {
  if (game.phase !== 'fly' || game.paused) return;
  if (document.pointerLockElement !== renderer.domElement && !game.lockFallback) return;
  e.preventDefault();
  player.thr = clamp(player.thr - Math.sign(e.deltaY) * 0.06, 0.25, 1);
}, { passive: false });

// --- touch: hold anywhere on the view to shoot. With gyro on the phone's
// tilt steers; without gyro a finger drag moves the aim circle (and holding
// still keeps the guns firing).
{
  const cv = renderer.domElement;
  cv.addEventListener('touchstart', (e) => {
    if (game.phase !== 'fly' || game.paused || !game.touch) return;
    e.preventDefault();
    SFX.ensure();
    touchFire = Math.min(e.touches.length, 3);
    if (!(gy.on && gy.have)) {
      for (const t of e.changedTouches) {
        if (gy.touchId == null) { gy.touchId = t.identifier; gy.lx = t.clientX; gy.ly = t.clientY; }
      }
    }
  }, { passive: false });
  cv.addEventListener('touchmove', (e) => {
    if (game.phase !== 'fly' || game.paused || !game.touch) return;
    e.preventDefault();
    if (gy.on && gy.have) return;
    for (const t of e.changedTouches) {
      if (t.identifier !== gy.touchId) continue;
      const dx = t.clientX - gy.lx, dy = t.clientY - gy.ly;
      gy.lx = t.clientX; gy.ly = t.clientY;
      const R = gateRadius();
      let px = aim.x * R + dx * 1.9, py = -aim.y * R + dy * 1.9;
      const d = Math.hypot(px, py);
      if (d > R) { px *= R / d; py *= R / d; }
      aim.x = px / R; aim.y = -py / R;
    }
  }, { passive: false });
  const endTouch = (e) => {
    if (!game.touch) return;
    touchFire = e.touches ? Math.max(0, e.touches.length) : 0;
    if (e.touches && gy.touchId != null) {
      let still = false;
      for (const t of e.touches) if (t.identifier === gy.touchId) still = true;
      if (!still) gy.touchId = null;
    }
  };
  cv.addEventListener('touchend', endTouch, { passive: false });
  cv.addEventListener('touchcancel', endTouch, { passive: false });
}

// Enlisted-style pointer aim: mouse travel moves the white pointer over the
// view; its offset from the centre is the stick deflection, so it stays where
// it is put (the aircraft keeps turning while the pointer is held off centre).
document.addEventListener('mousemove', (e) => {
  if (game.touch) return;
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
  mouse.zoom = false; mouse.fire = false;
  if (game.phase === 'fly' && !game.paused) pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'fly' && !game.paused) pauseGame();
  RES.windowStart = 0; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity; RES.bad = 0; RES.good = 0;
});

$('startbtn').addEventListener('click', () => startGame());
$('againbtn').addEventListener('click', () => { if (game.phase === 'over') startGame(); });
$('changebtn').addEventListener('click', () => { if (game.phase === 'over') enterBrief(); });

// touch control bar: hold-to-zoom, throttle nudges, view, pause, gyro reset
function wireTouchUI() {
  document.body.classList.toggle('touch', game.touch);
  if (!game.touch) return;
  const hold = (id, down, up, repeat) => {
    const n = $(id); if (!n) return;
    let timer = 0;
    const stop = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (timer) { clearInterval(timer); timer = 0; }
      if (up) up();
    };
    n.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { n.setPointerCapture(e.pointerId); } catch {}
      down();
      if (repeat) timer = setInterval(down, 110);
    });
    n.addEventListener('pointerup', stop);
    n.addEventListener('pointercancel', stop);
    n.addEventListener('lostpointercapture', () => stop());
    n.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  const tap = (id, fn) => {
    const n = $(id); if (!n) return;
    n.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); if (n.blur) n.blur(); });
  };
  hold('tb-zoom', () => { mouse.zoom = true; }, () => { mouse.zoom = false; });
  hold('tb-thr-up', () => { player.thr = clamp(player.thr + 0.1, 0.25, 1); });
  hold('tb-thr-dn', () => { player.thr = clamp(player.thr - 0.1, 0.25, 1); });
  tap('tb-view', () => toggleView());
  tap('tb-pause', () => { if (game.paused) resumeGame(); else pauseGame(); });
  tap('tb-gyro', () => gyroTap());
}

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
  for (const d of pools.debris) d.life = 0;
  for (let i = 0; i < pools.debris.length; i++) pools.debrisInst.setMatrixAt(i, _zeroM);
  pools.debrisInst.instanceMatrix.needsUpdate = true;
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
const _gunOut = { firing: false, mg: false, cannon: false, heavy: false, shots: 0, maxKick: 0, maxCal: 0, topGunId: '', topKind: 'mg' };
function updateGuns(e, wantFire, dt) {
  const rt = e.rt, T = e.tune;
  const out = _gunOut;
  out.firing = false; out.mg = false; out.cannon = false; out.heavy = false; out.shots = 0; out.maxKick = 0; out.maxCal = 0; out.topGunId = ''; out.topKind = 'mg'; out.cooledNow = false; out.overheatedNow = false;
  // barrel cooling / cook-off recovery
  rt.heat = Math.max(0, rt.heat - T.cool * dt);
  if (rt.overheated && rt.heat <= 0.5) { rt.overheated = false; out.cooledNow = true; }
  if (rt.heat < T.heatWarn - 0.12) rt.heatWarned = false;

  const canFire = wantFire && !rt.overheated && !rt.jammed && !e.dead && rt.ammo > 0;
  if (!canFire) {
    for (const b of rt.barrels) if (b.cd > 0) b.cd = Math.max(0, b.cd - dt);
    return out;
  }
  _gFwd.set(0, 0, -1).applyQuaternion(e.quat);
  _gRight.set(1, 0, 0).applyQuaternion(e.quat);
  _gUp.set(0, 1, 0).applyQuaternion(e.quat);
  const nose = T.spec.length * 0.42;
  for (const b of rt.barrels) {
    if (b.jam) continue;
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
      if (b.g.cal >= out.maxCal) { out.maxCal = b.g.cal; out.topGunId = b.g.id; out.topKind = b.g.kind; }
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
    if (live && !(t.src && t.src.net)) {
      const src = t.src;
      const opp = src && src.team === 'enemy' ? [player, ...allies] : enemies;
      let hit = null, hitT = 2, hx = 0, hy = 0, hz = 0;
      for (const tgt of opp) {
        if (tgt.dead || tgt.gone || tgt.inactive) continue;
        const hr = t.gun.kind === 'heavy' ? tgt.tune.hitRadius * 0.92 : tgt.tune.hitRadius;
        const tt = segHitParam(tgt.pos, t.prev, t.cur, hr);
        if (tt >= 0 && tt < hitT) { hit = tgt; hitT = tt; hx = _tcl.x; hy = _tcl.y; hz = _tcl.z; }
      }
      if (hit) {
        _hitPos.set(hx, hy, hz);
        const gun = t.gun;
        killTracer(t);
        // remote peers are authoritative over their own airframe: the hit is
        // resolved on the target after this shooter's round connects
        if (hit.net) hitNetRemote(hit, _hitPos, gun);
        else hitPlane(hit, _hitPos, gun, src);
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
  if (game.mp) return false;   // room skirmish is endless: pilots respawn
  for (const e of enemies) if (!e.dead) return false;
  return true;
}

/* --------------------------------------------------- torn-off parts / wrecks */
const NATION_PARTS = {
  us: [0x98a2a8, 0x394b5c, 0x586267, 0x2b2f31],
  de: [0x59654f, 0x3f4a3d, 0x8c9084, 0x2b2f2b],
  uk: [0x56614f, 0x3f4a3b, 0x7a6c4f, 0x2e332d],
  su: [0x4f5d4b, 0x6b7a66, 0x8f3a32, 0x30362f],
  jp: [0x5c6a54, 0x3f4b3d, 0x9a8c72, 0x2f3530],
};
const _wp = new THREE.Vector3(), _wv = new THREE.Vector3(), _wd = new THREE.Vector3();
function partColor(spec) {
  const a = NATION_PARTS[spec.nation] || NATION_PARTS.us;
  return a[Math.floor(Math.random() * a.length)];
}
// Break the defining airframe pieces free at the moment of the kill; they
// get the wreck's inherited velocity plus their own outward kick and tumble
// down to the sea on their own.
function shedParts(e, cause) {
  const span = e.tune.span, len = e.tune.spec.length;
  const side = e.wingLost || (Math.random() < 0.5 ? -1 : 1);
  const part = (lx, ly, lz, sx, sy, sz, col, kick, up, spin) => {
    _wp.set(lx, ly, lz).applyQuaternion(e.quat).add(e.pos);
    _wd.set(kick + rnd(-3, 3), up + rnd(-1, 2), rnd(-4, 4)).applyQuaternion(e.quat);
    _wv.copy(e.vel).multiplyScalar(0.94).add(_wd);
    spawnDebris(pools, _wp, _wv, sx, sy, sz, col, spin);
  };
  if (cause === 'wing') {
    // the whole torn-off wing panel plus the opposite tip and the tailplane
    part(side * span * 0.26, 0.04, len * 0.03, span * 0.52, 0.14, len * 0.27, partColor(e.spec), side * 17, 5, 4.6);
    part(-side * span * 0.36, 0.03, len * 0.02, span * 0.28, 0.12, len * 0.22, partColor(e.spec), -side * 9, 7, 5.4);
    part(0, 0.10, len * 0.34, span * 0.17, 0.09, len * 0.12, partColor(e.spec), 2, 9, 5.2);
  } else {
    part(side * span * 0.34, 0.04, len * 0.03, span * 0.31, 0.13, len * 0.24, partColor(e.spec), side * 14, 5, 4.6);
    part(-side * span * 0.19, 0.05, len * 0.20, span * 0.15, 0.08, len * 0.10, partColor(e.spec), -side * 6, 8, 5.4);
  }
  // canopy shard, cowling/propeller hub, and often a tail surface
  part(0, 0.55, -len * 0.04, 0.88, 0.55, 1.35, 0x8fa9b5, rnd(-5, 5), 9, 6);
  part(0, 0.02, -len * 0.43, 0.78, 0.78, 0.58, 0x3a3f41, rnd(-7, 7), 5, 5);
  if (cause === 'pilot' || Math.random() < 0.55) {
    part(rnd(-1, 1) * span * 0.42, 0.05, len * 0.36, span * 0.16, 0.07, len * 0.11, partColor(e.spec), rnd(-11, 11), 8, 6);
  }
}
function shedImpactDebris(e, how) {
  const span = e.tune.span;
  for (let i = 0; i < 5; i++) {
    _wp.set(e.pos.x + rnd(-2.5, 2.5), how === 'sea' ? 1.6 + rnd(0, 1.5) : Math.max(2, e.pos.y + rnd(-1, 1)), e.pos.z + rnd(-2.5, 2.5));
    _wv.set(rnd(-15, 15) + e.vel.x * 0.12, rnd(9, 24), rnd(-15, 15) + e.vel.z * 0.12);
    spawnDebris(pools, _wp, _wv, rnd(0.6, Math.max(1.2, span * 0.22)), rnd(0.08, 0.3), rnd(0.6, 1.9), partColor(e.spec), rnd(4, 9));
  }
}

// A fighter has been shot down. Credits the kill, posts to the feed and ends
// the sortie when the player goes down or the last hostile is destroyed. The
// airframe itself becomes a burning wreck (wreckStep) that falls and crashes.
function killPlane(target, src, gun, heavy, cause) {
  if (target.dead) return;
  target.dead = true; target.dyingT = 0; target.fire = true;
  target.deathCause = cause || 'shot';
  target.wreck = null; target.splashed = false;
  shedParts(target, target.deathCause);
  explodeAt(target.pos, true);
  const by = src && src.label ? src.label : null;
  const causeText = cause === 'pilot' ? 'Pilot killed by ' + (by || 'the enemy') + '.'
    : cause === 'wing' ? 'Wing torn off by ' + (by || 'the enemy') + '.'
    : cause === 'fire' ? 'Wrecked by fire.'
    : 'Shot down by ' + (by || 'the enemy') + '.';
  if (target === player) {
    game.enemyKills++;
    if (game.mode === 'squad') feedAdd('You are down.', 'enemy');
    if (game.mp) mp.lastHitCause = cause || 'shot';
    endGame(false, causeText);
    return;
  }
  if (src === player) {
    game.kills++;
    game.hitKill = true; game.hitKillT = game.time; game.hitMag = 1;
    SFX.hitTick(true, heavy);
    feedAdd(target.label + (cause === 'pilot' ? ' \u2014 pilot killed.' : cause === 'wing' ? ' \u2014 wing torn off.' : ' is down.'), 'ally');
  } else if (src && src.team === 'ally') {
    game.allyKills++;
    feedAdd(target.label + ' is down \u2014 ' + src.label + ' scores.', 'ally');
  } else if (src && src.team === 'enemy') {
    game.enemyKills++;
    feedAdd(target.label + ' is down \u2014 ' + src.label + ' scores.', 'enemy');
  } else if (target.team === 'enemy') {
    game.allyKills++;
    feedAdd(target.label + (cause === 'fire' ? ' burns and goes down.' : ' is down.'), 'ally');
  } else {
    game.enemyKills++;
    feedAdd(target.label + ' goes down.', 'enemy');
  }
  if (target.team === 'enemy' && enemiesAllDown()) {
    game.focus = target;
    if (game.mode === 'duel') {
      endGame(true, cause === 'pilot' ? target.label + '\u2019s pilot is killed.'
        : cause === 'wing' ? target.label + '\u2019s wing tears off.'
        : target.label + ' is down.');
    } else endGame(true, 'All enemy fighters are down.');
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

  // subsystem hit: assign the round to an airframe component and apply its effects
  const compId = pickComponent(target, pos);
  const cc = target.comp[compId];
  cc.hp = Math.max(0, cc.hp - dmg * (heavy ? 1.12 : 1.0));
  if (compId === 'fuel' && compFrac(target, 'fuel') < 0.45 && Math.random() < 0.4) target.fire = true;
  if (compId === 'engine' && compFrac(target, 'engine') <= 0.001) target.fire = true;
  if (compId === 'wingL' && cc.hp <= 0) target.wingLost = -1;
  if (compId === 'wingR' && cc.hp <= 0) target.wingLost = 1;
  applyComponentState(target, false);

  if (target.hull <= 0) { killPlane(target, src, gun, heavy, 'shot'); return; }
  if (compFrac(target, 'pilot') <= 0.001) { killPlane(target, src, gun, heavy, 'pilot'); return; }
  const wl = target.comp.wingL.hp <= 0 ? -1 : target.comp.wingR.hp <= 0 ? 1 : 0;
  if (wl) { target.wingLost = wl; killPlane(target, src, gun, heavy, 'wing'); }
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
function splashPlane(p, big, how) {
  if (p.splashed) return;
  p.splashed = true;
  p.gone = true;
  if (p.mesh) p.mesh.visible = false;
  const sea = how !== 'ground';
  const y = sea ? 2 : Math.max(2, p.pos.y);
  explodeAt(_hitPos.set(p.pos.x, y, p.pos.z), big);
  if (sea) p.pos.y = 2;
  for (let i = 0; i < 3; i++) emitSmoke(pools, p.pos.x + rnd(-5, 5), y + rnd(0, 5), p.pos.z + rnd(-5, 5), true);
  p.wreck = null;
}

// Unforced loss: sea, cliffs or the barrage balloon.
function crashPlane(e, how) {
  if (e.dead) return;
  if (e === player) {
    e.dead = true; e.fire = true; e.deathCause = 'crash';
    if (game.mp) { mp.lastHitBy = null; mp.lastHitCause = 'crash'; }
    shedParts(e, 'crash');
    if (how === 'sea') {
      splashPlane(e, true, 'sea');
      endGame(false, 'Hit the water at ' + Math.round(e.speed * 3.6) + ' km/h.');
    } else if (how === 'balloon') {
      e.gone = true; e.mesh.visible = false;
      explodeAt(_hitPos.set(e.pos.x, 620, e.pos.z), true);
      endGame(false, 'Flew into a barrage balloon.');
    } else {
      e.gone = true; e.mesh.visible = false;
      explodeAt(_hitPos.set(e.pos.x, Math.max(2, e.pos.y), e.pos.z), true);
      endGame(false, 'Flew into the cliffs.');
    }
    return;
  }
  e.dead = true; e.dyingT = 0; e.fire = true; e.deathCause = 'crash';
  shedParts(e, 'crash');
  if (how === 'sea') { splashPlane(e, true, 'sea'); e.gone = true; }
  else {
    e.gone = true;
    if (e.mesh) e.mesh.visible = false;
    if (how === 'balloon') explodeAt(_hitPos.set(e.pos.x, 620, e.pos.z), true);
    else { if (e.pos.y < 360) shedImpactDebris(e, 'ground'); explodeAt(_hitPos.set(e.pos.x, Math.max(2, e.pos.y), e.pos.z), true); }
  }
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
  makeComponents(e);
  applyComponentState(e, true);
  e.smokeT = 0; e.propSpin = Math.random() * 6; e.deathCause = '';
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
  game.mp = !!mp.joined;
  mpRoundClear();
  setActiveSquad();
  // park every pooled airframe; the active ones are placed below
  for (const e of enemyPool.concat(allyPool)) {
    if (e.mesh) e.mesh.visible = false;
    e.dead = true; e.gone = true; e.splashed = false; e.pilot = null; e.fire = false;
    e.dyingT = 0; e.wreck = null; e.wingLost = 0;
  }
  if (game.mp) {
    // room skirmish: spawn on the sector rim and bring in one hostile
    // airframe per connected pilot (they appear as their telemetry arrives)
    const sp = mpPickSpawn();
    placeBody(player, sp.pos, sp.dir, 158, 0.85);
    for (const rec of netPeers.values()) {
      if (netList.length >= MP_MAX_PEERS) break;
      const e = mpEnsureEnt(rec);
      e.inactive = true; e.gone = true; e.dead = false; e.hull = 0; e.hullFrac = 0; e.netSeen = false; e.wreck = null;
      if (e.mesh) e.mesh.visible = false;
    }
    bot = netList[0] || enemyPool[0];
    game.opening = 'room'; game.openingLabel = 'SQUADRON ROOM ' + mp.roomId; game.openingSeed = 0;
  } else {
    mp.lastHitBy = null; mp.lastHitCause = '';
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
  $('bandwho').textContent = game.mp ? ('ROOM ' + mp.roomId) : (foeSpec.name.toUpperCase() + ' \u00b7 ' + foeSpec.pilot.toUpperCase());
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
  if (game.mp) feedAdd('ROOM ' + mp.roomId + ' \u2014 ' + (mp.peers.size + 1) + ' pilots in the fight. Good hunting.', 'info');
  else if (game.mode === 'squad') feedAdd('SCRAMBLE \u2014 eight hostiles inbound. Good hunting.', 'info');

  recenterAim(); mouse.fire = false; mouse.zoom = false; zoomSm = 1;
  game.compAlert = ''; game.compAlertT = -9;
  touchFire = 0; gy.baseSet = false; gy.touchId = null;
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
  // A room code typed in the briefing joins that squadron before take-off;
  // if the signalling network is unreachable we fall back to a solo sortie.
  const code = el.room ? normRoomCode(el.room.value) : '';
  if (code && !mp.joined && !mpSoloFallback) {
    mpPendingStart = true;
    if ((!mp.connecting || mp.connectingCode !== code) && el.startbtn) setText(el.startbtn, 'JOINING ROOM ' + code + '\u2026');
    mpJoinRoom(code);
    return;
  }
  mpSoloFallback = false; mpPendingStart = false;
  if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
  SFX.ensure();
  SFX.startBed();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  $('briefing').classList.add('hidden');
  $('endsheet').classList.add('hidden');
  $('hud').classList.remove('hidden');
  game.phase = 'fly';
  document.body.classList.add('flying');
  setupRound();
  gy.baseSet = false;
  if (game.touch) {
    // gyro permission must be requested inside the user gesture
    if (!gy.on) enableGyro(); else updTouchUI();
  }
  requestLock();
  last = performance.now();
}

function enterBrief() {
  game.phase = 'brief'; game.paused = false; game.endShown = false;
  game.mp = false; mpPendingStart = false; mpSoloFallback = false; game.mpRespawnAt = 0;
  mpRoundClear();
  if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
  const rs0 = $('respawn'); if (rs0) rs0.classList.add('hidden');
  $('hud').classList.add('hidden');
  $('endsheet').classList.add('hidden');
  $('paused').classList.add('hidden');
  $('briefing').classList.remove('hidden');
  document.body.classList.remove('locked', 'cockpit-view', 'flying', 'gyro-on');
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
  clearPools(); recenterAim(); mouse.fire = false; mouse.zoom = false; zoomSm = 1;
  touchFire = 0; gy.on = false; gy.baseSet = false;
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
    e.dead = true; e.gone = true; e.splashed = false; e.pilot = null;
    e.dyingT = 0; e.wreck = null; e.wingLost = 0;
  }
  game.hudTarget = null; game.focus = null;
  game.view = 'chase'; game.snapCam = true;
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld; camera.fov = 40; camera.updateProjectionMatrix();
  renderBrief();
  updMpUI();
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
  const endNow = performance.now();
  game.endAt = endNow + (win ? 1500 : 1750);
  game.endShown = false; game.deathT = 0; game.deathAngle = Math.random() * TAU;
  if (game.mp) {
    // room skirmish: report the loss (with the attacker's id for kill credit)
    // and schedule a fresh airframe after the death cam
    game.mpRespawnAt = endNow + 4600;
    mp.sendEv({ k: 'down', by: mp.lastHitBy ? mp.lastHitBy.id : null, cause: mp.lastHitCause || 'shot' });
    mp.lastHitBy = null; mp.lastHitCause = '';
    game.focus = null;
  }
  game.paused = false;
  $('paused').classList.add('hidden');
  $('hud').classList.add('hidden');
  for (const k in keys) keys[k] = false;
  mouse.fire = false; mouse.zoom = false; touchFire = 0;
  recenterAim();
  clearTracers();
  if (player.cockpit) player.cockpit.group.visible = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
  document.body.classList.remove('locked', 'cockpit-view', 'flying', 'gyro-on');
}
function showEndSheet() {
  if (game.endShown) return;
  game.endShown = true;
  if (game.mp) {
    const rs = $('respawn'); if (!rs) return;
    const rw = $('respawn-why'); if (rw) rw.textContent = game.why || 'Shot down.';
    const ri = $('respawn-in'); if (ri) ri.textContent = '';
    rs.classList.remove('hidden');
    return;
  }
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
  // Gyro steering: tilt the phone like a yoke. The world-up vector in the
  // handset frame comes from beta/gamma, rotated into the current screen
  // orientation; the neutral pose is captured when gyro is enabled/reset.
  if (gy.on && gy.have) {
    const gs = gyroSteer(gy.beta, gy.gamma);
    const gk = 1 - Math.exp(-dt * 15);
    aim.x += (gs.x - aim.x) * gk;
    aim.y += (gs.y - aim.y) * gk;
  }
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
  _in.fire = !!keys.Space || mouse.fire || touchFire > 0;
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
    if (!e.comp) continue;
    const eng = compFrac(e, 'engine'), oil = compFrac(e, 'oil'), cool = compFrac(e, 'coolant');
    const fuel = compFrac(e, 'fuel'), wing = Math.min(compFrac(e, 'wingL'), compFrac(e, 'wingR'));
    const critical = e.fire || e.hullFrac < 0.20 || eng < 0.22 || fuel < 0.22;
    const smoking = critical || e.hullFrac < 0.36 || eng < 0.60 || oil < 0.65 || cool < 0.65 || fuel < 0.60 || wing < 0.32;
    if (smoking) {
      e.smokeT -= dt;
      if (e.smokeT <= 0) {
        e.smokeT = critical ? 0.075 : 0.16;
        emitSmoke(pools, e.pos.x, e.pos.y, e.pos.z, critical);
      }
    }
    if (e.fire) {
      if (Math.random() < dt * 24) {
        _tmpB.set(rnd(-1.5, 1.5), rnd(-0.5, 1.5), rnd(-1.5, 1.5)).applyQuaternion(e.quat).add(e.pos);
        burstSparks(pools, _tmpB, 1);
      }
    } else if ((eng < 0.25 || e.hullFrac < 0.15) && Math.random() < dt * 13) {
      _tmpB.set(0, 0, -1).applyQuaternion(e.quat).multiplyScalar(e.tune.spec.length * 0.32).add(e.pos);
      burstSparks(pools, _tmpB, 1);
    }
  }
}

// Aircraft fires burn the airframe down over time; a burning fighter that is
// not finished off still goes down on its own.
function updateFires(dt) {
  for (const e of allPlanes()) {
    if (e.dead || e.gone || !e.fire || e.net) continue;
    const rate = e === player ? 2.3 : 2.9;
    e.hull = Math.max(0, e.hull - rate * dt);
    e.hullFrac = clamp(e.hull / e.hullMax, 0, 1);
    if (e.hull <= 0) killPlane(e, null, null, false, 'fire');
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
  const Te = effTune(e);
  const dec = AI.think(P, {
    bot: e, target: tgt, T: Te, tT: tgt.tuneEff || effTune(tgt),
    time: game.time, dt, hits: P.hitCount || 0, ceiling: 4600,
  });
  e.thinkFire = dec.fire;
  e.firing = dec.fire;
  stepFlight(e, dec, Te, dt);
  applyDamageEffects(e, dt);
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
  stepFlight(player, input, effTune(player), dt);
  applyDamageEffects(player, dt);
  const pg = updateGuns(player, input.fire, dt);
  game.rounds = player.rt.rounds;
  if (pg.firing && game.mp) mp.sendFire(pg.topGunId, pg.shots);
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
    if (e.dead) { if (!e.gone) wreckStep(e, dt); }
    else stepAIPlane(e, dt);
  }
  for (const e of enemies) {
    if (e.net) continue;   // remote pilots are integrated by mpUpdate
    if (e.dead) { if (!e.gone) wreckStep(e, dt); }
    else stepAIPlane(e, dt);
  }

  // the world
  world.balloon.position.y = 620 + Math.sin(game.time * 0.24) * 11;
  world.balloon.getWorldPosition(_balloonPos);
  for (const e of allPlanes()) {
    if (e.net || e.dead || e.gone) continue;   // remotes report their own crashes
    if (e.pos.distanceTo(_balloonPos) < 19) crashPlane(e, 'balloon');
    if (game.phase !== 'fly') return;
  }
  for (const e of allPlanes()) {
    if (e.net || e.dead || e.gone) continue;
    if (e.pos.y < 12) crashPlane(e, 'sea');
    else if (terrainHit(e)) crashPlane(e, 'cliffs');
    if (game.phase !== 'fly') return;
  }

  updateFires(dt);
  if (game.phase !== 'fly') return;
  syncVisuals(dt);
  updateTracers(dt, true);
  updateSmokes(pools, dt);
  updateSparks(pools, dt);
  updateDebris(pools, dt);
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
// Dead airframes are real wrecks: the engine is gone, so they fall under
// gravity with drag and tumble, burning, until they hit the sea (or cliffs).
// Nothing disappears in mid-air; parts already torn off fall separately.
const _wq = new THREE.Quaternion(), _wAxis = new THREE.Vector3();
function initWreck(e) {
  const w = e.wreck || (e.wreck = { omega: new THREE.Vector3(), drag: 0.022 });
  w.omega.set(rnd(0.45, 1.2), rnd(-0.75, 0.75), rnd(-1.9, 1.9) + (e.wingLost || 0) * 2.8);
  w.drag = 0.022;
  // engine gone and the wing stalls: the nose drops into a steep dive and
  // the wreck falls away, no matter how steeply it was climbing when hit
  const sp = Math.hypot(e.vel.x, e.vel.y, e.vel.z) || 140;
  e.vel.x *= 0.35; e.vel.z *= 0.35;
  e.vel.y = Math.min(e.vel.y * 0.3, -0.9 * sp);
  e.smokeT = 0;
}
function wreckStep(e, dt) {
  e.dyingT += dt;
  if (!e.wreck) initWreck(e);
  const w = e.wreck;
  e.vel.y -= 9.81 * dt;
  e.vel.multiplyScalar(Math.exp(-w.drag * dt));
  e.pos.addScaledVector(e.vel, dt);
  const spin = w.omega.length();
  if (spin > 1e-5) {
    _wq.setFromAxisAngle(_wAxis.copy(w.omega).divideScalar(spin), spin * dt);
    e.quat.premultiply(_wq).normalize();
  }
  w.omega.multiplyScalar(Math.exp(-0.10 * dt));
  e.smokeT -= dt;
  if (e.smokeT <= 0) {
    e.smokeT = 0.05;
    emitSmoke(pools, e.pos.x, e.pos.y, e.pos.z, true);
    if (Math.random() < 0.45) burstSparks(pools, e.pos, 1);
  }
  if (e.pos.y <= 3.2 || terrainHit(e)) impactWreck(e, e.pos.y <= 3.2 ? 'sea' : 'ground');
}
function impactWreck(e, how) {
  if (e.gone) return;
  shedImpactDebris(e, how);
  e.fire = true;
  splashPlane(e, true, how);
}

function updateDeathCam(dt) {
  game.deathT += dt;
  game.time += dt;
  for (const e of allPlanes()) {
    if (!e.net && e.dead && !e.gone) wreckStep(e, dt);
  }
  if (!player.dead && !player.gone) {
    stepFlight(player, { x: 0, y: 0, thr: 0.8 }, effTune(player), dt);
    applyDamageEffects(player, dt);
  }
  assignAITargets(0);
  for (const e of [...allies, ...enemies]) {
    if (e.net || e.dead || e.gone || !e.pilot) continue;
    const tgt = e.pilot.target;
    if (tgt && planeAlive(tgt)) {
      const Te = effTune(e);
      const dec = AI.think(e.pilot, {
        bot: e, target: tgt, T: Te, tT: tgt.tuneEff || effTune(tgt),
        time: game.time, dt, hits: e.pilot.hitCount || 0, ceiling: 4600,
      });
      stepFlight(e, dec, Te, dt);
      applyDamageEffects(e, dt);
    }
  }
  updateFires(dt);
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
  updateDebris(pools, dt);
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

  // Right mouse (or touch ZOOM button) pulls the field of view in slightly;
  // it is a focus zoom, the aim circle still sits where it points.
  const zoomT = (mouse.zoom && game.phase === 'fly') ? CAM.zoomFov : 1;
  zoomSm += (zoomT - zoomSm) * (1 - Math.exp(-dt * 12));
  if (Math.abs(zoomSm - zoomT) < 0.0006) zoomSm = zoomT;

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
    camera.fov = CAM.cockpitFov * zoomSm;
    camPos.copy(_eyeW);
    camFovCur = CAM.cockpitFov * zoomSm;
    game.snapCam = false;
  } else {
    if (game.snapCam) {
      camFovCur = CAM.fov * zoomSm;
      camPos.copy(player.pos).addScaledVector(_camFwd, -CAM.back).addScaledVector(_camUp, CAM.up);
      game.snapCam = false;
    } else {
      _camWant.copy(player.pos).addScaledVector(_camFwd, -CAM.back).addScaledVector(_camUp, CAM.up);
      camPos.lerp(_camWant, 1 - Math.exp(-dt * 14));
      camFovCur += (CAM.fov * zoomSm - camFovCur) * (1 - Math.exp(-dt * 6));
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
/* ============================================================== multiplayer */
// Squadron dogfight: every other pilot in the Trystero room is a hostile
// airframe in this arena. The local simulation stays authoritative over the
// local aircraft; remote aircraft are dead-reckoned between 20 Hz telemetry
// packets, hits are detected by the shooter and applied by the target.
const netPeers = new Map();   // peerId -> { id, label, specId, ent, last, applied, ... }
const netList = [];           // remote entities of the current room round (enemies === netList)
const MP_BASE_LEAD = 0.055, MP_LERP_KP = 12, MP_LERP_KQ = 14, MP_LERP_KV = 8;
const MP_MAX_PEERS = 15;
let mpPendingStart = false, mpErrCode = '', mpCopyT = 0, mpSoloFallback = false;
const _mpQ = new THREE.Quaternion(), _mpQ2 = new THREE.Quaternion(), _mpAxis = new THREE.Vector3();
const _mpFwd = new THREE.Vector3(), _mpRight = new THREE.Vector3(), _mpUp = new THREE.Vector3();
const _mpV = new THREE.Vector3(), _mpCol = new THREE.Color();

const mp = createNet({
  getState: mpBuildState,
  onStatus: () => { updMpUI(); },
  onPeers: () => {},
  onPeerJoin: (id, label) => mpPeerJoin(id, label),
  onPeerLeave: (id) => mpPeerLeave(id),
  onState: (id, msg, recvAt) => mpOnState(id, msg, recvAt),
  onFire: (id, msg) => mpOnFire(id, msg),
  onHit: (id, msg) => mpOnHit(id, msg),
  onEv: (id, msg) => mpOnEv(id, msg),
});

function mpNewRec(id, label) {
  return {
    id, label: label || callsignFor(id), specId: 'bf109g6', ent: null,
    last: null, applied: null, recvAt: 0, lagMin: Infinity, respawnTs: 0, joinedAt: performance.now(),
    prevTs: null, prevRecvAt: 0, jitMin: Infinity, extraMs: null,
  };
}
function mpBuildState(now) {
  const up = (game.phase === 'fly' || game.phase === 'over') && game.mp;
  const st = {
    a: up ? 1 : 0,
    n: mp.label || callsignFor(mp.selfId || 'pilot'),
    i: player.spec.id,
    k: game.kills,
  };
  if (up) {
    st.d = (player.dead || player.gone) ? 1 : 0;
    st.h = Math.round(clamp(player.hull / player.hullMax, 0, 1) * 1000) / 1000;
    st.p = [Math.round(player.pos.x * 100) / 100, Math.round(player.pos.y * 100) / 100, Math.round(player.pos.z * 100) / 100];
    st.v = [Math.round(player.vel.x * 100) / 100, Math.round(player.vel.y * 100) / 100, Math.round(player.vel.z * 100) / 100];
    const q = player.quat;
    st.q = [Math.round(q.x * 1e4) / 1e4, Math.round(q.y * 1e4) / 1e4, Math.round(q.z * 1e4) / 1e4, Math.round(q.w * 1e4) / 1e4];
    const w = player.omega;
    st.w = [Math.round(w.x * 1000) / 1000, Math.round(w.y * 1000) / 1000, Math.round(w.z * 1000) / 1000];
    st.t = Math.round(player.thr * 100) / 100;
  }
  return st;
}

function mpPickSpawn() {
  const n = 8, i = Math.floor(Math.random() * n);
  const a = (i / n) * TAU, cx = 0, cz = -4200, r = 2700;
  const pos = new THREE.Vector3(cx + Math.sin(a) * r, 1300 + (i % 3) * 190, cz + Math.cos(a) * r);
  const dir = new THREE.Vector3(cx - pos.x, 40, cz - pos.z).normalize();
  return { pos, dir };
}

/* ------------------------------------------------------------- callsigns */
// Each remote aircraft carries a camera-facing nameplate above it: callsign,
// airframe and a live hull bar.
function makeCallsignMarker(e) {
  const cv = document.createElement('canvas');
  cv.width = 320; cv.height = 80;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true, fog: false });
  const sp = new THREE.Sprite(mat);
  sp.visible = false; sp.renderOrder = 4;
  scene.add(sp);
  e._mkCv = cv; e._mkTex = tex; e._mkHull = -1;
  mpMarkerDraw(e);
  return sp;
}
function mpMarkerDraw(e) {
  const cv = e._mkCv; if (!cv) return;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 320, 80);
  const hf = clamp(e.hullFrac, 0, 1);
  e._mkHull = hf;
  g.fillStyle = 'rgba(10,12,16,0.55)';
  g.fillRect(4, 6, 312, 68);
  g.strokeStyle = 'rgba(255,178,126,0.85)'; g.lineWidth = 2;
  g.strokeRect(4, 6, 312, 68);
  g.font = '700 25px Consolas, "Courier New", monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffd9b8';
  g.fillText((e.label + ' \u00b7 ' + e.spec.name).toUpperCase().slice(0, 19), 14, 27);
  g.fillStyle = 'rgba(233,228,211,0.2)'; g.fillRect(14, 49, 292, 12);
  g.fillStyle = hf > 0.5 ? '#f0a93c' : hf > 0.22 ? '#ff8a4a' : '#e2553f';
  g.fillRect(14, 49, Math.max(2, 292 * hf), 12);
  if (e._mkTex) e._mkTex.needsUpdate = true;
}
function mpMarkerTick(e) {
  const m = e.marker; if (!m) return;
  if (e.dead || e.gone || e.inactive) { if (m.visible) m.visible = false; return; }
  if (Math.abs((e.hullFrac || 0) - (e._mkHull == null ? -1 : e._mkHull)) > 0.04) mpMarkerDraw(e);
  const dx = e.pos.x - camera.position.x, dy = e.pos.y - camera.position.y, dz = e.pos.z - camera.position.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 14 || dist > 5200) { if (m.visible) m.visible = false; return; }
  m.visible = true;
  m.position.set(e.pos.x, e.pos.y + e.tune.spec.length * 0.5 + 3.8, e.pos.z);
  const w = clamp(dist * 0.135, 6, 900);
  m.scale.set(w, w * 0.25, 1);
}

function mpDisposeRemote(e) {
  if (!e) return;
  if (e.mesh) { disposeMesh(e.mesh); e.mesh = null; }
  if (e.marker) {
    scene.remove(e.marker);
    if (e.marker.material) {
      if (e.marker.material.map) e.marker.material.map.dispose();
      e.marker.material.dispose();
    }
    e.marker = null;
  }
  e._mkCv = null; e._mkTex = null;
}
function mpEnsureEnt(rec) {
  if (rec.ent) return rec.ent;
  const spec = PLANES[rec.specId] || PLANES[game.enemy];
  const e = makeEntity(spec, true, 'enemy', rec.label);
  e.net = true; e.peerId = rec.id; e.pilot = null; e.inactive = true; e.gone = true; e.dead = false;
  e.hull = 0; e.hullFrac = 0; e.netSeen = false;
  e.netPos = new THREE.Vector3(); e.netVel = new THREE.Vector3();
  e.netQuat = new THREE.Quaternion(); e.netOmega = new THREE.Vector3();
  e.netThr = 0.85; e.peer = rec;
  prepEntity(e, spec, 'enemy', rec.label);
  e.net = true; e.peerId = rec.id; e.pilot = null;
  e.mesh.visible = false;
  e.marker = makeCallsignMarker(e);
  rec.ent = e;
  netList.push(e);
  return e;
}
function mpPlaceRemote(e, p, q, v) {
  _mpV.set(p[0], p[1], p[2]);
  const vx = v ? v[0] : 0, vy = v ? v[1] : 0, vz = v ? v[2] : -150;
  const sp = Math.hypot(vx, vy, vz) || 150;
  _mpFwd.set(vx / sp, vy / sp, vz / sp);
  if (!isFinite(_mpFwd.x) || _mpFwd.lengthSq() < 0.5) _mpFwd.set(0, 0, -1);
  placeBody(e, _mpV, _mpFwd, clamp(sp, 40, 260), 0.85);
  e.quat.set(q[0], q[1], q[2], q[3]).normalize();
  e.vel.set(vx, vy, vz); e.speed = sp;
  e.netPos.copy(e.pos); e.netVel.copy(e.vel); e.netQuat.copy(e.quat); e.netOmega.set(0, 0, 0);
  e.netThr = 0.85; e.netSeen = true; e.inactive = false; e.gone = false; e.dead = false; e.netCreditDone = false;
  e.wreck = null; e._mkHull = -1;
  if (e.mesh) { e.mesh.position.copy(e.pos); e.mesh.quaternion.copy(e.quat); e.mesh.visible = true; }
  mpMarkerDraw(e);
}
function mpStepRemote(e, dt) {
  // dead reckoning between packets: the predicted state keeps flying with
  // the last reported velocity and body rates ...
  e.netPos.addScaledVector(e.netVel, dt);
  const w = e.netOmega, wl = w.length();
  if (wl > 1e-4) {
    _mpQ.setFromAxisAngle(_mpAxis.copy(w).divideScalar(wl), wl * dt);
    e.netQuat.multiply(_mpQ).normalize();
  }
  // ... and the rendered body chases it smoothly (no rubber-banding)
  const kp = 1 - Math.exp(-dt * MP_LERP_KP), kq = 1 - Math.exp(-dt * MP_LERP_KQ), kv = 1 - Math.exp(-dt * MP_LERP_KV);
  e.pos.lerp(e.netPos, kp);
  e.vel.lerp(e.netVel, kv);
  e.quat.slerp(e.netQuat, kq);
  e.speed = e.vel.length();
  e.thr = e.netThr;
}
function mpConsumeState(rec, ent) {
  const msg = rec.last;
  if (!msg || msg === rec.applied) return;
  if (rec.respawnTs && (msg.ts || 0) < rec.respawnTs) return;   // pre-respawn packet still in flight
  rec.applied = msg;
  if (!msg.a) {
    ent.inactive = true; ent.gone = true; ent.dead = false; ent.hull = 0; ent.hullFrac = 0; ent.fire = false;
    if (ent.mesh) ent.mesh.visible = false;
    return;
  }
  const p = msg.p, v = msg.v, q = msg.q;
  if (!p || !v || !q) return;
  if (msg.i && PLANES[msg.i] && ent.spec.id !== msg.i) {
    prepEntity(ent, PLANES[msg.i], 'enemy', rec.label);
    ent.net = true; ent.peerId = rec.id; ent.pilot = null; ent.wreck = null; ent._mkHull = -1;
    mpMarkerDraw(ent);
  }
  if (msg.n && msg.n !== rec.label) {
    rec.label = String(msg.n).slice(0, 12);
    if (ent.label !== rec.label) { ent.label = rec.label; mpMarkerDraw(ent); }
  }
  if (msg.d) {
    if (!ent.dead) mpNetDown(ent, null, 'shot');
    ent.hull = 0; ent.hullFrac = 0;
    return;
  }
  if (ent.inactive || ent.dead || !ent.netSeen) mpPlaceRemote(ent, p, q, v);
  // Network jitter buffer: compare arrival spacing with send spacing (both are
  // clock-domain independent, so the peers' performance.now() origins don't
  // matter). Excess delay above the best-case transit is added as extra
  // extrapolation lead, keeping remote motion steady on a jittery link.
  if (rec.prevTs != null) {
    const dRecv = rec.recvAt - rec.prevRecvAt;
    const dSend = (msg.ts || 0) - rec.prevTs;
    if (dSend > 0 && dSend < 500 && dRecv >= 0 && dRecv < 1500) {
      const jit = clamp(dRecv - dSend, 0, 150);
      if (jit < rec.jitMin) rec.jitMin = jit;
      const extraMs = clamp(jit - rec.jitMin, 0, 140);
      rec.extraMs = rec.extraMs == null ? extraMs : rec.extraMs + (extraMs - rec.extraMs) * 0.25;
    }
  }
  rec.prevTs = msg.ts || 0; rec.prevRecvAt = rec.recvAt;
  const extra = clamp((rec.extraMs || 0) / 1000, 0, 0.14);
  const lead = MP_BASE_LEAD + extra + 1 / MP_LERP_KP;
  const leadQ = MP_BASE_LEAD + extra + 1 / MP_LERP_KQ;
  _mpV.set(v[0], v[1], v[2]);
  ent.netPos.set(p[0], p[1], p[2]).addScaledVector(_mpV, lead);
  ent.netVel.copy(_mpV);
  ent.netThr = msg.t != null ? msg.t : 0.8;
  if (msg.w) ent.netOmega.set(msg.w[0], msg.w[1], msg.w[2]); else ent.netOmega.set(0, 0, 0);
  _mpQ.set(q[0], q[1], q[2], q[3]).normalize();
  const wl = ent.netOmega.length();
  if (wl > 1e-4) {
    _mpQ2.setFromAxisAngle(_mpAxis.copy(ent.netOmega).divideScalar(wl), wl * leadQ);
    _mpQ.multiply(_mpQ2).normalize();
  }
  ent.netQuat.copy(_mpQ);
  const h = clamp(msg.h != null ? msg.h : 1, 0, 1);
  if (h !== ent.hullFrac) { ent.hullFrac = h; ent.hull = h * ent.hullMax; }
  // teleport-sized corrections snap instead of gliding across the sky
  if (ent.pos.distanceToSquared(ent.netPos) > 60 * 60) {
    ent.pos.copy(ent.netPos); ent.quat.copy(ent.netQuat); ent.vel.copy(ent.netVel);
  }
}

function mpNetDown(ent, byId, cause) {
  if (!ent.net) return;
  if (!ent.dead) {
    ent.dead = true; ent.dyingT = 0; ent.fire = true; ent.deathCause = cause || 'shot';
    ent.wreck = null; ent.splashed = false;
    if (ent.mesh) ent.mesh.visible = true;
    shedParts(ent, ent.deathCause);
    explodeAt(ent.pos, true);
  }
  if (ent.netCreditDone) return;
  const mine = byId && byId === mp.selfId;
  if (mine) {
    ent.netCreditDone = true;
    game.kills++;
    game.hitKill = true; game.hitKillT = game.time; game.hitMag = 1;
    SFX.hitTick(true, true);
    feedAdd(ent.label + (cause === 'pilot' ? ' \u2014 pilot killed.' : cause === 'wing' ? ' \u2014 wing torn off.' : ' is down.'), 'ally');
    return;
  }
  const killer = byId && netPeers.get(byId);
  if (killer) { ent.netCreditDone = true; feedAdd(ent.label + ' is down \u2014 ' + killer.label + ' scores.', 'ally'); }
  else feedAdd(ent.label + (cause === 'fire' ? ' burns and goes down.' : cause === 'crash' ? ' goes down.' : ' is down.'), 'ally');
}

// Shooter-side hit resolution against a remote aircraft: sparks and the hit
// marker play immediately; the target's machine deducts the damage.
function hitNetRemote(target, pos, gun) {
  if (!target.net || target.dead || target.gone) return;
  const heavy = gun.kind === 'heavy' || gun.kind === 'cannon';
  burstSparks(pools, pos, gun.kind === 'heavy' ? 12 : heavy ? 7 : 3);
  if (Math.random() < (heavy ? 0.42 : 0.14)) emitSmoke(pools, pos.x, pos.y, pos.z, false);
  game.hits++;
  game.hitT = game.time; game.hitHeavy = heavy;
  game.hitMag = Math.max(game.hitMag, gun.kind === 'heavy' ? 1 : heavy ? 0.72 : 0.42);
  if (game.time - game.lastTick > 0.055) { game.lastTick = game.time; SFX.hitTick(false, heavy); }
  mp.sendHit(target.peerId, gun.dmg, gun.id, pickComponent(target, pos));
}

// The local airframe has been hit by a remote pilot's round (authoritative
// on this machine): apply hull + component damage and maybe go down.
function mpApplyNetHit(msg, fromId) {
  if (!game.mp || player.dead || game.phase === 'brief') return;
  const gDef = GUNS[msg.g] || GUNS.m2_50;
  const dmg = clamp(+msg.d || gDef.dmg, 0.05, 120);
  const heavy = gDef.kind === 'heavy' || gDef.kind === 'cannon';
  const attacker = netPeers.get(fromId);
  const aLabel = attacker ? attacker.label : 'A hostile';
  game.taken++; game.dmgTaken += dmg;
  game.shake = Math.min(1, game.shake + (gDef.kind === 'heavy' ? 0.55 : heavy ? 0.32 : 0.135));
  game.vig = Math.min(1, game.vig + (gDef.kind === 'heavy' ? 0.55 : heavy ? 0.34 : 0.18));
  if (game.time - game.lastTakenSfx > 0.07) { game.lastTakenSfx = game.time; SFX.hit(); }
  _tmpB.set(rnd(-2.4, 2.4), rnd(-1, 1), rnd(-2.4, 2.4)).applyQuaternion(player.quat).add(player.pos);
  burstSparks(pools, _tmpB, heavy ? 6 : 3);
  player.hull = Math.max(0, player.hull - dmg);
  player.hullFrac = clamp(player.hull / player.hullMax, 0, 1);
  const compId = COMP_ORDER.includes(msg.c) ? msg.c : pickComponent(player, _tmpB);
  const cc = player.comp[compId];
  cc.hp = Math.max(0, cc.hp - dmg * (heavy ? 1.12 : 1.0));
  if (compId === 'fuel' && compFrac(player, 'fuel') < 0.45 && Math.random() < 0.4) player.fire = true;
  if (compId === 'engine' && compFrac(player, 'engine') <= 0.001) player.fire = true;
  if (compId === 'wingL' && cc.hp <= 0) player.wingLost = -1;
  if (compId === 'wingR' && cc.hp <= 0) player.wingLost = 1;
  applyComponentState(player, false);
  const gun = { id: msg.g || gDef.id, name: gDef.name, kind: gDef.kind, dmg, cal: gDef.cal };
  const src = { label: aLabel, team: 'enemy', net: true, peerId: fromId };
  mp.lastHitBy = { id: fromId, label: aLabel };
  mp.lastHitCause = 'shot';
  if (player.hull <= 0) { killPlane(player, src, gun, heavy, 'shot'); return; }
  if (compFrac(player, 'pilot') <= 0.001) { killPlane(player, src, gun, heavy, 'pilot'); return; }
  if (player.comp.wingL.hp <= 0 || player.comp.wingR.hp <= 0) killPlane(player, src, gun, heavy, 'wing');
}

function mpOnFire(peerId, msg) {
  if (!game.mp || game.phase === 'brief') return;
  const rec = netPeers.get(peerId), e = rec && rec.ent;
  if (!e || e.dead || e.gone || e.inactive || !e.mesh) return;
  const gun = e.tune.guns.find((g) => g.id === msg.g) || e.tune.guns[0];
  if (!gun) return;
  const n = clamp(Math.round(msg.n || 1), 1, 4);
  _mpFwd.set(0, 0, -1).applyQuaternion(e.quat);
  _mpRight.set(1, 0, 0).applyQuaternion(e.quat);
  _mpUp.set(0, 1, 0).applyQuaternion(e.quat);
  const nose = e.tune.spec.length * 0.42;
  const box = { x: 0, y: 0.04, g: gun };
  for (let i = 0; i < n; i++) {
    box.x = (gun.x.length ? gun.x[(i + (msg.k || 0)) % gun.x.length] : 0) * 0.85;
    spawnRound(e, box, _mpFwd, _mpRight, _mpUp, nose);
  }
  const d = e.pos.distanceTo(player.pos);
  if (d < 1700) SFX.botGun(d, gun.kind === 'heavy' ? 'heavy' : gun.kind === 'cannon' ? 'cannon' : 'mg');
}
function mpOnHit(_peerId, msg) {
  if (!msg || (msg.t && msg.t !== mp.selfId)) return;
  mpApplyNetHit(msg, _peerId);
}
function mpOnEv(peerId, msg) {
  if (!game.mp || game.phase === 'brief') return;
  const rec = netPeers.get(peerId);
  if (!rec) return;
  if (msg.k === 'down') {
    const ent = rec.ent;
    if (ent) mpNetDown(ent, msg.by || null, msg.cause || 'shot');
  } else if (msg.k === 'spawn') {
    if (msg.ts) rec.respawnTs = msg.ts;
    if (msg.p && msg.q && msg.v && msg.ts) {
      if (rec.last && (rec.last.ts || 0) >= msg.ts) return;   // a newer packet already moved them
      const ent = rec.ent || mpEnsureEnt(rec);
      if (msg.i && PLANES[msg.i] && ent.spec.id !== msg.i) prepEntity(ent, PLANES[msg.i], 'enemy', rec.label);
      ent.net = true; ent.peerId = rec.id; ent.pilot = null;
      mpPlaceRemote(ent, msg.p, msg.q, msg.v);
    }
  }
}
function mpOnState(id, msg, recvAt) {
  let rec = netPeers.get(id);
  if (!rec) {
    rec = mpNewRec(id, msg && msg.n);
    netPeers.set(id, rec);
    updMpUI();
  }
  rec.last = msg; rec.recvAt = recvAt;
  if (msg && msg.n) rec.label = String(msg.n).slice(0, 12);
  if (msg && msg.i && PLANES[msg.i]) rec.specId = msg.i;
  if (!game.mp) updMpUI();
}
function mpPeerJoin(id) {
  let rec = netPeers.get(id);
  if (!rec) { rec = mpNewRec(id); netPeers.set(id, rec); }
  if (game.mp && game.phase !== 'brief') {
    if (!rec.ent) mpEnsureEnt(rec);
    if (!rec.joinedMsg) { rec.joinedMsg = true; feedAdd(rec.label + ' joined the fight.', 'info'); }
  }
  updMpUI();
}
function mpPeerLeave(id) {
  const rec = netPeers.get(id);
  if (rec && rec.ent) {
    const e = rec.ent, i = netList.indexOf(e);
    if (i >= 0) netList.splice(i, 1);
    mpDisposeRemote(e);
    rec.ent = null;
    if (game.hudTarget === e) game.hudTarget = null;
    if (game.focus === e) game.focus = null;
    if (game.mp && game.phase !== 'brief') feedAdd(rec.label + ' left the fight.', 'info');
  }
  netPeers.delete(id);
  updMpUI();
}
function mpRoundClear() {
  for (const e of netList) mpDisposeRemote(e);
  netList.length = 0;
  for (const rec of netPeers.values()) { rec.ent = null; rec.applied = null; rec.lagMin = Infinity; rec.respawnTs = 0; rec.last = null; rec.recvAt = 0; rec.joinedMsg = false; rec.prevTs = null; rec.prevRecvAt = 0; rec.jitMin = Infinity; rec.extraMs = null; }
  game.hudTarget = null; game.focus = null;
}

// Endless room skirmish: after a short death-cam a downed pilot is back in
// the air at a fresh sector point with a full airframe.
function mpRespawnPlayer() {
  if (!game.mp) return;
  const sp = mpPickSpawn();
  clearPools();
  placeBody(player, sp.pos, sp.dir, 158, 0.85);
  if (player.cockpit) { player.cockpit.markDirty(); player.cockpit.group.visible = false; }
  mp.lastHitBy = null; mp.lastHitCause = '';
  game.time = 0; game.deathT = 0; game.endShown = false; game.endAt = 0; game.mpRespawnAt = 0;
  game.paused = false; game.focus = null; game.hudTarget = null; game.snapCam = true;
  game.hitKill = false; game.hitMag = 0; game.compAlert = ''; game.compAlertT = -9;
  game.rounds = 0; game.hits = 0;
  game.win = false; game.why = '';
  recenterAim(); zoomSm = 1; mouse.fire = false; mouse.zoom = false; touchFire = 0; gy.baseSet = false;
  for (const k in keys) keys[k] = false;
  $('endsheet').classList.add('hidden');
  const rs = $('respawn'); if (rs) rs.classList.add('hidden');
  $('hud').classList.remove('hidden');
  document.body.classList.add('flying');
  document.body.classList.toggle('cockpit-view', game.view === 'cockpit');
  document.body.classList.toggle('gyro-on', !!(game.touch && gy.on && gy.have));
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  game.phase = 'fly';
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld;
  camera.fov = game.view === 'cockpit' ? CAM.cockpitFov : CAM.fov;
  camera.updateProjectionMatrix();
  game.snapCam = true;
  resetHudCache();
  game.lastStall = -9; game.lastTick = -9; game.lastTakenSfx = -9; game.lastWarn = -9; game.lastHotSfx = -9;
  SFX.ensure(); SFX.startBed();
  last = performance.now();
  mp.sendEv({
    k: 'spawn', ts: Math.round(performance.now()), i: player.spec.id,
    p: [Math.round(player.pos.x * 100) / 100, Math.round(player.pos.y * 100) / 100, Math.round(player.pos.z * 100) / 100],
    v: [Math.round(player.vel.x * 100) / 100, Math.round(player.vel.y * 100) / 100, Math.round(player.vel.z * 100) / 100],
    q: [player.quat.x, player.quat.y, player.quat.z, player.quat.w],
  });
  requestLock();
}

function mpUpdate(dt) {
  if (!mp.joined) return;
  const now = performance.now();
  mp.update(now);
  if (!game.mp) return;
  for (let i = netList.length - 1; i >= 0; i--) {
    const e = netList[i], rec = e.peer;
    if (!rec || rec.ent !== e) { netList.splice(i, 1); continue; }
    mpConsumeState(rec, e);
    if (!e.inactive) {
      if (e.dead) { if (!e.gone) wreckStep(e, dt); }
      else if (game.phase !== 'brief') mpStepRemote(e, dt);
    }
    if (e.mesh) {
      e.mesh.position.copy(e.pos);
      e.mesh.quaternion.copy(e.quat);
      e.mesh.visible = !e.gone && !e.inactive;
    }
    mpMarkerTick(e);
  }
}

/* ------------------------------------------------------------ room UI glue */
function syncRoomURL(code) {
  try {
    const u = new URL(location.href);
    if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
    history.replaceState(null, '', u.toString());
  } catch {}
}
function updMpUI() {
  const st = el['mp-status'] || $('mp-status'); if (!st) return;
  let text = '', cls = '';
  const flying = [...netPeers.values()].filter((r) => r.last && r.last.a).length + (game.mp ? 1 : 0);
  if (mp.connecting) {
    text = 'JOINING ROOM ' + (mp.connectingCode || '') + '\u2026';
  } else if (mp.joined) {
    const n = mp.peers.size + 1;
    if (n > 1) {
      text = game.phase === 'brief'
        ? 'ROOM ' + mp.roomId + ' \u00b7 ' + n + ' PILOTS CONNECTED' + (flying > 1 ? ' \u00b7 ' + (flying - 1) + ' IN THE AIR' : ' \u00b7 READY')
        : 'ROOM ' + mp.roomId + ' \u00b7 ' + n + ' PILOTS CONNECTED \u00b7 ' + flying + ' IN THE AIR';
    } else {
      text = 'ROOM ' + mp.roomId + ' \u00b7 WAITING FOR OTHER PILOTS \u2014 SHARE THE LINK';
    }
    cls = 'on';
  } else if (mp.err) {
    text = mpSoloFallback ? 'ROOM UNAVAILABLE \u00b7 FLYING SOLO' : 'ROOM UNAVAILABLE \u00b7 ' + mp.err.slice(0, 48).toUpperCase();
    cls = 'err';
  } else {
    text = 'SOLO SORTIE \u00b7 ENTER A ROOM CODE TO FLY AGAINST FRIENDS';
  }
  setText(st, text);
  setCls(st, 'on', cls === 'on');
  setCls(st, 'err', cls === 'err');
  const copyBtn = el.mpcopy || $('mpcopy');
  if (copyBtn && performance.now() > mpCopyT) setText(copyBtn, 'COPY INVITE LINK');
  const pl = el.pleave || $('pleave');
  if (pl) setCls(pl, 'hidden', !mp.joined);
}
function copyFallback(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch {}
}
function mpCopyInvite() {
  let code = normRoomCode(el.room ? el.room.value : '');
  if (!code) {
    code = makeRoomCode(4);
    if (el.room) el.room.value = code;
    syncRoomURL(code);
    if (!mp.joined) mpJoinRoom(code);
  }
  const url = location.origin + location.pathname + '?room=' + code;
  const done = () => {
    mpCopyT = performance.now() + 1700;
    if (el.mpcopy) setText(el.mpcopy, 'COPIED \u2713');
    setTimeout(updMpUI, 1800);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done, () => { copyFallback(url); done(); });
  } else { copyFallback(url); done(); }
  updMpUI();
}
async function mpJoinRoom(code) {
  code = normRoomCode(code);
  mpErrCode = '';
  if (!code) { mpLeaveRoom(); return { ok: false }; }
  if (el.room) el.room.value = code;
  syncRoomURL(code);
  updMpUI();
  const res = (mp.joined && mp.roomId === code) ? { ok: true, roomId: code } : await mp.join(code);
  if (res && res.ok) {
    mpErrCode = ''; mpSoloFallback = false;
    if (mpPendingStart && game.phase === 'brief') {
      mpPendingStart = false;
      if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
      startGame();
    }
  } else {
    mpErrCode = code;
    if (mpPendingStart && game.phase === 'brief') {
      // couldn't reach the signalling network: take off solo instead
      mpPendingStart = false; mpSoloFallback = true;
      if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
      startGame();
    }
  }
  if (game.phase === 'brief') renderBrief();
  updMpUI();
  return res;
}
function mpLeaveRoom() {
  mpPendingStart = false; mpErrCode = ''; mpSoloFallback = false;
  if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
  mp.leave();
  mpRoundClear();
  for (const rec of netPeers.values()) { if (rec.ent) { mpDisposeRemote(rec.ent); rec.ent = null; } }
  netPeers.clear();
  mp.lastHitBy = null; mp.lastHitCause = '';
  if (el.room) el.room.value = '';
  syncRoomURL('');
  if (game.phase !== 'brief') enterBrief();
  else { renderBrief(); updMpUI(); }
}
function wireMpUI() {
  const room = el.room; if (!room) return;
  room.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); room.blur(); mpJoinRoom(room.value); }
    else if (e.key === 'Escape') room.blur();
  });
  room.addEventListener('input', () => {
    mpErrCode = ''; mpSoloFallback = false;
    const c = normRoomCode(room.value);
    if (room.value !== c) room.value = c;
    if (!c) { if (mp.joined || mp.connecting) mpLeaveRoom(); else syncRoomURL(''); }
    updMpUI();
  });
  room.addEventListener('change', () => {
    mpSoloFallback = false;
    const c = normRoomCode(room.value);
    if (!c) { if (mp.joined || mp.connecting) mpLeaveRoom(); else { syncRoomURL(''); updMpUI(); } }
    else if (!mp.joined || mp.roomId !== c || mp.connecting) mpJoinRoom(c);
  });
  room.addEventListener('blur', () => { room.value = normRoomCode(room.value); });
  room.addEventListener('focus', () => mp.warm());
  if (el.mpjoin) el.mpjoin.addEventListener('click', () => {
    let c = normRoomCode(room.value);
    if (!c) { c = makeRoomCode(4); room.value = c; }
    if (el.mpjoin.blur) el.mpjoin.blur();
    mpSoloFallback = false;
    mpJoinRoom(c);
  });
  if (el.mpcopy) el.mpcopy.addEventListener('click', () => { mpCopyInvite(); if (el.mpcopy.blur) el.mpcopy.blur(); });
  if (el.pleave) el.pleave.addEventListener('click', () => { mpLeaveRoom(); if (el.pleave && el.pleave.blur) el.pleave.blur(); });
  if (el.respawnBtn) el.respawnBtn.addEventListener('click', () => { if (game.mp) mpRespawnPlayer(); });
  // deep link: ?room=CODE joins that squadron on load
  try {
    const c0 = normRoomCode(new URLSearchParams(location.search).get('room') || '');
    if (c0) { room.value = c0; mpJoinRoom(c0); }
    // otherwise fetch the Trystero module in the background while the pilot
    // reads the briefing, so joining a room later is instant
    else setTimeout(() => mp.warm(), 700);
  } catch {}
  updMpUI();
}

/* ===================================================================== HUD */
const el = {};
function bindHud() {
  for (const id of ['alt', 'spd', 'thrbar', 'thrpct', 'gload', 'hullbar', 'hullpct', 'heatbar', 'heatpct',
    'ammo', 'gunrows', 'bandwho', 'bandsub', 'warn', 'arrow', 'vig', 'reticle', 'lock', 'lead',
    'stickmark', 'hitmark', 'paused', 'hint', 'keyhint', 'hud', 'teamMode', 'teamA', 'teamE', 'killfeed',
    'locks', 'dmg-list', 'touch', 't-hint', 'tb-fire', 'tb-gyro', 'tb-zoom', 'tb-view', 'tb-pause',
    'tb-thr-up', 'tb-thr-dn', 'mpjoin', 'mpcopy', 'pleave', 'mp-status', 'pilots', 'startbtn',
    'respawn', 'respawn-why', 'respawn-in', 'respawn-btn']) el[id] = $(id);
  el.room = $('room-code');
  el.respawnBtn = $('respawn-btn');
  el.respawnIn = $('respawn-in');
  el.respawnWhy = $('respawn-why');
  el.dmgList = $('dmg-list');
  el.dmgNodes = [...document.querySelectorAll('#dmg [data-comp]')];
  el.tk = [];
}
const _tkPath = 'M-20 -12 v-8 h8 M20 -12 v-8 h-8 M-20 12 v8 h8 M20 12 v8 h-8';
function ensureBrackets(n) {
  if (!el.locks) return;
  while (el.tk.length < n) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tk'); svg.setAttribute('width', '54'); svg.setAttribute('height', '54');
    svg.setAttribute('viewBox', '-27 -27 54 54');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', _tkPath);
    svg.appendChild(p);
    el.locks.appendChild(svg);
    el.tk.push(svg);
  }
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
  for (const e of enemies) if (!e.dead && !e.gone && !e.inactive) enemyAlive++;
  if (game.mp) {
    const pilots = 1 + enemyAlive + allies.filter((e) => !e.dead).length;
    setText(el.teamMode, 'SKIRMISH');
    setText(el.teamA, 'PILOTS ' + pilots);
    setText(el.teamE, 'KILLS ' + game.kills);
    setCls(el.teamA, 'low', pilots <= 1);
    if (el.pilots) { setText(el.pilots, 'ROOM ' + mp.roomId); setCls(el.pilots, 'hidden', false); }
  } else {
    setText(el.teamMode, game.mode === 'squad' ? 'SCRAMBLE' : 'DUEL');
    setText(el.teamA, 'ALLIES ' + allyAlive + '/' + (allies.length + 1));
    setText(el.teamE, 'HOSTILES ' + enemyAlive + '/' + enemies.length);
    setCls(el.teamA, 'low', allyAlive <= 2 && game.mode === 'squad');
    if (el.pilots) setCls(el.pilots, 'hidden', true);
  }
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

  if (ht && dist < 4500 && onScreen) {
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

  // every other live fighter gets its own bracket: all hostiles amber (the
  // focus target keeps the big red #lock) and wingmen cool blue
  {
    const marks = [];
    for (const e of enemies) if (planeAlive(e) && e !== ht) marks.push(e);
    for (const e of allies) if (planeAlive(e)) marks.push(e);
    ensureBrackets(marks.length);
    for (let i = 0; i < el.tk.length; i++) {
      const node = el.tk[i], e = marks[i];
      let show = false;
      if (e) {
        const dx = e.pos.x - player.pos.x, dy = e.pos.y - player.pos.y, dz = e.pos.z - player.pos.z;
        const de = Math.hypot(dx, dy, dz);
        const front = _hCam.copy(e.pos).applyMatrix4(camera.matrixWorldInverse).z < 0;
        if (front && de < 5200) {
          const p = _hNdc.copy(e.pos).project(camera);
          if (Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.97 && p.z < 1) {
            const s = clamp(1150 / Math.max(1, de), 0.36, 1.2);
            setStyle(node, 'left', ((p.x * 0.5 + 0.5) * W) + 'px');
            setStyle(node, 'top', ((-p.y * 0.5 + 0.5) * H) + 'px');
            setStyle(node, 'transform', 'translate(-50%,-50%) scale(' + s.toFixed(2) + ')');
            setStyle(node, 'opacity', clamp(0.92 - de / 6500, 0.28, 0.7).toFixed(2));
            setCls(node, 'ally', e.team === 'ally');
            show = true;
          }
        }
      }
      if (!show) setStyle(node, 'opacity', '0');
    }
  }

  // gun-line sight: the reticle and the hit ticks sit where the nose (gun
  // line) actually points, so the sight visibly converges onto the pointer
  // drawn at the depth of the aim point, so with the nose on the pointer the
  // sight sits exactly under the pointer circle (no perspective offset)
  _hGun.copy(player.pos).addScaledVector(fwd, game.aimDist || 650).project(camera);
  let gx = (_hGun.x * 0.5 + 0.5) * W, gyh = (-_hGun.y * 0.5 + 0.5) * H;
  if (!isFinite(gx) || !isFinite(gyh) || _hGun.z > 1) { gx = W / 2; gyh = H / 2; }
  gx = clamp(gx, 22, W - 22); gyh = clamp(gyh, 22, H - 22);
  const gxs = gx.toFixed(1) + 'px', gys = gyh.toFixed(1) + 'px';
  setStyle(el.reticle, 'left', gxs);
  setStyle(el.reticle, 'top', gys);
  setStyle(el.hitmark, 'left', gxs);
  setStyle(el.hitmark, 'top', gys);
  setCls(el.reticle, 'hot', rt.overheated);
  setCls(el.reticle, 'warm', !rt.overheated && rt.heat > T.heatWarn);
  setStyle(el.reticle, 'transform', 'translate(-50%,-50%) scale(' + (1 + game.kick * 0.16).toFixed(3) + ')');

  // ---- own-aircraft component damage schematic
  for (let i = 0; i < el.dmgNodes.length; i++) {
    const node = el.dmgNodes[i], id = node.getAttribute('data-comp');
    let frac;
    if (id === 'hull') frac = player.hullFrac;
    else if (id === 'wingL' && player.wingLost === -1) frac = 0;
    else if (id === 'wingR' && player.wingLost === 1) frac = 0;
    else frac = compFrac(player, id);
    const st = stateOfFrac(frac);
    setCls(node, 's-light', st === 'light');
    setCls(node, 's-heavy', st === 'heavy');
    setCls(node, 's-crit', st === 'crit');
  }
  {
    let txt = '', crit = false;
    if (game.compAlert && game.time - game.compAlertT < 2.4) {
      txt = game.compAlert;
      crit = txt.indexOf('LOST') >= 0;
    } else {
      const worst = [];
      for (const id of COMP_ORDER) {
        const f = compFrac(player, id), st = stateOfFrac(f);
        if (st === 'heavy' || st === 'crit') worst.push([st === 'crit' ? 0 : 1, f, id]);
      }
      worst.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      txt = worst.slice(0, 2).map((w) => COMP_NAMES[w[2]] + (w[0] === 0 ? ' LOST' : '')).join(' \u00b7 ');
      crit = worst.length > 0 && worst[0][0] === 0;
    }
    setText(el.dmgList, txt);
    setCls(el.dmgList, 'crit', crit);
  }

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
  setCls(el.hint, 'hidden', game.touch || document.pointerLockElement === renderer.domElement || game.lockFallback || game.paused);
  setStyle(el.keyhint, 'opacity', (game.time < 9 || game.view === 'cockpit') ? '0.62' : '0.26');
  if (game.touch) {
    const on = gy.on && gy.have;
    setCls(el['tb-gyro'], 'on', on);
    setText(el['tb-gyro'], on ? 'GYRO \u2713' : 'GYRO');
    setText(el['t-hint'], on ? 'TILT PHONE TO STEER \u00b7 HOLD SCREEN TO FIRE'
      : (gy.err === 'NO GYRO' ? 'DRAG TO STEER & FIRE \u00b7 GYRO UNAVAILABLE' : 'DRAG TO STEER & FIRE \u00b7 TAP GYRO TO TILT-STEER'));
    setCls(el['t-hint'], 'hidden', !(game.time < 9 && game.time > 0.4));
  }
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
  $('mode-line').textContent = mp.joined
    ? 'ROOM SKIRMISH \u00b7 every other pilot in room ' + mp.roomId + ' is hostile \u00b7 downed pilots respawn.'
    : game.mode === 'squad'
      ? 'Lead three wingmen vs eight hostiles \u00b7 blue tracers are friendly.'
      : 'One opposing ace, one on one \u00b7 pick your opening and win.';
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
    e.dead = true; e.gone = true; e.splashed = false; e.pilot = null;
    e.dyingT = 0; e.wreck = null; e.wingLost = 0;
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
    if (game.mp && game.endShown) {
      const left = Math.max(0, game.mpRespawnAt - performance.now());
      const rin = el.respawnIn || $('respawn-in');
      if (rin) setText(rin, 'BACK IN THE AIR IN ' + Math.ceil(left / 1000) + '\u2026');
      if (left <= 0) mpRespawnPlayer();
    }
  }
  mpUpdate(dt);
  updateWorld(dt);
  // window.__DF_NORENDER is a test-only switch: it keeps the simulation and
  // network loops running at full rate on software-rendered CI browsers
  if (!window.__DF_NORENDER) renderScene();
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
  setMode, gy, enableGyro, gyroTap, recalibrateGyro, gyroSteer,
  gyroInput(beta, gamma, angle) {
    if (angle != null) gy.forceAngle = angle;
    gy.beta = beta; gy.gamma = gamma; gy.have = true;
  },
  setTouch(v) {
    game.touch = v !== false;
    const on = game.touch;
    gy.on = false; gy.have = false; gy.baseSet = false;
    document.body.classList.toggle('touch', on);
    if (!on) document.body.classList.remove('gyro-on', 'flying');
  },
  get touchFire() { return touchFire; },
  mp, mpJoin: mpJoinRoom, mpLeave: mpLeaveRoom, mpCopyInvite, mpRespawn: mpRespawnPlayer,
  get netPeers() { return netPeers; }, get netList() { return netList; },
  mpStatus() {
    return {
      joined: mp.joined, connecting: mp.connecting, roomId: mp.roomId, selfId: mp.selfId, label: mp.label,
      err: mp.err, url: mp.url, peers: [...mp.peers.keys()], stats: Object.assign({}, mp.stats),
      gameMp: game.mp, net: netList.map((e) => ({
        label: e.label, spec: e.spec.id, inactive: !!e.inactive, dead: !!e.dead, gone: !!e.gone,
        hull: +e.hull.toFixed(1), x: +e.pos.x.toFixed(1), y: +e.pos.y.toFixed(1), z: +e.pos.z.toFixed(1),
        hasMarker: !!e.marker && e.marker.visible, meshVisible: !!(e.mesh && e.mesh.visible),
        netSeen: !!e.netSeen, peerId: e.peerId,
      })),
    };
  },
  // test hooks: inject a synthetic remote packet / hit without a second tab
  mpInjectState(id, msg) {
    let rec = netPeers.get(id);
    if (!rec) { rec = mpNewRec(id, msg && msg.n); netPeers.set(id, rec); }
    if (msg && msg.n) rec.label = String(msg.n).slice(0, 12);
    if (msg && msg.i && PLANES[msg.i]) rec.specId = msg.i;
    if (game.mp && game.phase !== 'brief' && !rec.ent) mpEnsureEnt(rec);
    rec.last = msg; rec.recvAt = performance.now();
    if (game.mp && rec.ent) mpConsumeState(rec, rec.ent);
    updMpUI();
  },
  mpInjectHit(peerId, msg) { mpApplyNetHit(msg, peerId); },
  mpInjectEv(peerId, msg) {
    let rec = netPeers.get(peerId);
    if (!rec) { rec = mpNewRec(peerId); netPeers.set(peerId, rec); }
    mpOnEv(peerId, msg);
  },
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
wireTouchUI();
wireMpUI();
enterBrief();
requestAnimationFrame((t) => { last = t; frame(t); });

