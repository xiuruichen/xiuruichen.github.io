import {weatherSystem} from './df-weather.js?v=alert4';
import {breakup} from './df-breakup.js?v=alert4';
/* Iron Skies | modern and classic air combat */
import {createJetDeck,drawVisor} from './df-deck.js?v=alert4';
import {receiver,damageMap} from './df-avionics.js?v=alert4';
import * as THREE from 'three';
import {
  PLANES, PLANE_ORDER, NATIONS, NATION_ORDER, GUNS, MISSILES,
  planesOf, planesOfEra, nationHasEra, tuneFor, powerHp, jetSpeedKmh, opponentOrder,
} from './df-data.js?v=alert4';
import { createFlight } from './df-flight.js?v=alert4';
import { createModels } from './df-models.js';
import { createJetModels } from './df-jetmodels.js?v=alert4';
import { createWorldKit } from './df-world.js?v=alert4';
import { createCockpit } from './df-cockpit.js?v=alert4';
import { createAI } from './df-ai.js';
import { createNet, makeRoomCode, normRoomCode, callsignFor } from './df-mp.js?v=alert4';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const FWD = new THREE.Vector3(0, 0, -1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const Fl = createFlight(THREE);
const { aimPlaneAlong, stepFlight, newBody, wrapPi } = Fl;
const jetModels = createJetModels(THREE);
const models = createModels(THREE, jetModels);
const { SFX, buildWorld, makePools, emitSmoke, updateSmokes, burstSparks, updateSparks, spawnDebris, updateDebris, MAP_IDS, MAP_LIST } = createWorldKit(THREE);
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
  // modern matchups; classic pairings kept below
  f22a: 'su57', f35a: 'su57', fa18e: 'su35s',
  eft_de: 'rafale_c', tornado_ecr: 'su35s', eft_uk: 'su35s', f35b: 'su57',
  su57: 'f22a', su35s: 'fa18e',
  f15j: 'j20', f2a: 'j20', f35a_jp: 'j20',
  rafale_c: 'eft_de', j20: 'f22a', gripen_e: 'su35s',
  p51d: 'bf109g6', p47d: 'fw190a8', bf109g6: 'p51d', bf109u4: 'p47d', fw190a8: 'p51d',
  spitfire: 'bf109g6', tempest: 'fw190a8', yak3: 'bf109g6', yak9t: 'fw190a8',
  a6m5: 'p51d', ki84: 'p47d',
};

// Touch controls are deliberately an iPhone-only experience. Hybrid laptops
// and tablets (Surface, iPad, etc.) keep the normal computer controls even if
// they expose touch input or a coarse pointer.
const IS_IPHONE = (() => {
  try { return /iPhone/i.test(navigator.userAgent || ''); }
  catch { return false; }
})();
const IS_TOUCH = IS_IPHONE;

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
scene.fog = new THREE.Fog(0xbac8d1, 1800, 21800);

const camera = new THREE.PerspectiveCamera(CAM.fov, innerWidth / innerHeight, CAM.nearWorld, CAM.farWorld);
camera.position.set(24, 1408, -2978);

const SUN_DIR = new THREE.Vector3(0.45, 0.38, 0.8).normalize();
const sun = new THREE.DirectionalLight(0xffe2b8, 2.1);
sun.position.copy(SUN_DIR).multiplyScalar(10000);
sun.layers.enable(1);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbadfff,1.15);
fill.position.set(-3,5,-6); scene.add(fill);
const hemi = new THREE.HemisphereLight(0xd4e7ff, 0x586174, 1.1);
hemi.layers.enable(1);
scene.add(hemi);
let solarGlow;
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
  solarGlow=sprite;scene.add(sprite);
}

let world = buildWorld(scene, 'channel');
const pools = makePools(scene);
const weather=weatherSystem(THREE,scene,camera,sun,hemi,fill,solarGlow,SFX);
pools.ground = (x, y, z) => {
  if(y>1050)return false;
  for(const c of world.colliders)if(Math.abs(x-c.x)<c.hx && Math.abs(z-c.z)<c.hz &&
    y<(c.heightAt?c.heightAt(x-c.x,z-c.z):c.top)+2)return true;
  return false;
};
const fragments=breakup(THREE,scene,(x,y,z)=>y<.4||pools.ground(x,y,z),p=>{
  if(p.distanceToSquared(camera.position)<2000**2)emitSmoke(pools,p.x,p.y,p.z,false);
});

/* --------------------------------------------------------------- arena maps */
// Room codes hash deterministically to an arena; solo sorties fly THE CHANNEL.
function mapForRoom(code) {
  if (!code) return 'channel';
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); }
  return MAP_IDS[(h >>> 0) % MAP_IDS.length];
}
function disposeWorld(w) {
  if (!w) return;
  for (const obj of [w.sky,w.sea,w.staticRoot,w.clouds,w.balloonGroup,...w.ships.map(s=>s.group)]) {
    if (obj && (obj===w.sky || obj===w.sea || obj===w.clouds)) obj.material.dispose();
    if (!obj) continue;
    if (obj.parent) obj.parent.remove(obj);
    obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}
function setWorldMap(mapId) {
  const id = MAP_IDS.includes(mapId) ? mapId : 'channel';
  if (world && world.mapId === id) return;
  const old = world;
  world = buildWorld(scene, id);
  disposeWorld(old);
  sun.position.copy(world.sky.material.uniforms.lightDir.value).multiplyScalar(10000);
  scene.fog.color.setHex(id === 'desert' ? 0xe9c4a0 : id === 'fjord' ? 0xb8c8d2 : 0xbac8d1);
  scene.background.setHex(id === 'desert' ? 0xe2b78e : id === 'fjord' ? 0x9db8cc : 0x9db4c8);
  worldT = 0;
}
function applyWorldForRoom(code) { setWorldMap(mapForRoom(code)); }

/* ================================================================== state */
const game = {
  phase: 'brief', paused: false, view: 'chase', mode: 'squad',
  selected: 'f22a', enemy: 'su57', nation: 'us', era: 'modern',
  targetHold: 0, mslEvent: '', mslEventT: -9, threat: 0, rwrT: 0,
  time: 0, briefT: 0, deathT: 0, deathAngle: 0, endAt: 0, endShown: false,
  rounds: 0, hits: 0, taken: 0, dmgTaken: 0, kills: 0, allyKills: 0, enemyKills: 0,
  hitT: -9, hitKillT: -9, hitMag: 0, hitHeavy: false, hitKill: false,
  shake: 0, vig: 0, kick: 0, feed: [], focus: null, hudTarget: null,
  win: false, why: '', opening: '', openingLabel: '',
  snapCam: true, lastStall: -9, lastTick: -9, lastTakenSfx: -9, lastWarn: -9, lastHotSfx: -9,
  botShots: 0, bag: [], traceHits: null, lastFrame: 0, frames: 0,
  touch: IS_TOUCH, compAlert: '', compAlertT: -9,
  showScore: false, scoreRefT: 0,
  // multiplayer squadron dogfight (room) session
  mp: false, mpRespawnAt: 0,
};
const SQUAD = { allies: 3, enemies: 8 };
const ALLY_NAMES = ['Blue Two', 'Blue Three', 'Blue Four'];

const keys = Object.create(null);
let touchBurn = false;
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
    kills: null, streak: 0, streakBest: 0,
    // modern ordnance / sensors
    mslAmmo: T.missiles.map((m) => m.count), mslSel: 0, mslCd: 0,
    flares: T.flares || 0, flareMax: T.flares || 0, flareCd: 0,
    radarLock: { tgt: null, prog: 0 }, irLock: { tgt: null, prog: 0, mslId: '' },
    lockTgt: null, lockProg: 0, lockKind: '', _abWas: false,
    aiTarget: null, aiMslId: '', aiMslT: 0, aiMslCd: 0, aiLockT: 0,
  });
  makeComponents(e);
  return e;
}

/* ------------------------------------------------------- component damage */
// Each airframe carries its own set of subsystems. Rounds that strike the
// aircraft are assigned to the engine, oil/coolant systems, fuel tanks,
// wings, tail, pilot or guns by hit location; damage there degrades the
// effective flight model / armament instead of only subtracting a hull bar.
const COMP_ORDER = ['engine', 'oil', 'coolant', 'fuel', 'wingL', 'wingR', 'tail', 'pilot', 'guns', 'radar'];
const COMP_NAMES = {
  engine: 'ENGINE', oil: 'OIL', coolant: 'COOLANT', fuel: 'FUEL',
  wingL: 'WING L', wingR: 'WING R', tail: 'TAIL', pilot: 'PILOT', guns: 'GUNS', radar:'RADAR',
};
function makeComponents(e) {
  const h = e.tune.hull;
  const maxes = {
    engine: 0.50, oil: 0.30, coolant: 0.30, fuel: 0.40,
    wingL: 0.58, wingR: 0.58, tail: 0.45, pilot: 0.34, guns: 0.38, radar:.48,
  };
  const c = {}, st = {};
  for (const id of COMP_ORDER) {
    const mx = Math.max(1, h * maxes[id]);
    c[id] = { hp: mx, max: mx };
    st[id] = 'ok';
  }
  fragments.set(e,0,false);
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
  if(target.tune.jet) {
    // Jets have aft engines and a forward cockpit. Use the same zones as the plan view.
    const a=Math.abs(nx)*.5,v=(nz+1)*.5;
    if(v>.83 || (v>.69 && a>.12)) return 'tail';
    if(a>.16 && v>.17) return nx<0?'wingL':'wingR';
    return v<.15?'radar':v<.32?'pilot':v<.4?'guns':v<.49?'coolant':v<.59?'fuel':v<.66?'oil':'engine';
  }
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
    wingArea:T.wingArea*(1-.115*((e.fracture&1)+((e.fracture>>1)&1))),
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
  if(!init&&e.tune.jet){
    const mask=(compFrac(e,'wingL')<.37?1:0)|(compFrac(e,'wingR')<.37?2:0)|(compFrac(e,'tail')<.26?4:0);
    if(mask & ~e.fracture){
      fragments.set(e,mask|e.fracture);
      if(e===player){game.shake=1;SFX.hit();feedAdd(mask&4?'STABILIZER LOST':'OUTER WING LOST','enemy');}
    }
  }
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
    e.quat.multiply(_qRoll.setFromAxisAngle(ROLL_AXIS, -bias * (.16+.59*Math.min(1.6,e.speed/220)) * dt));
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
  if (mesh.userData.baked) return; // shared cache owns these resources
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
    player.cockpit.panelTex.dispose();
    player.cockpit.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if(o.material && (player.cockpitSpec && PLANES[player.cockpitSpec]?.jet || player.cockpit.panelMesh?.material===o.material))o.material.dispose();
      if (o.material && o.material.map && o.material === player.cockpit.reticleMat) o.material.map.dispose();
    });
    player.cockpit = null;
  }
  const cp = spec.jet ? createJetDeck(THREE,spec,()=>({foes:enemies,p:player})) : createCockpit(THREE,spec,T);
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
  game.paused = true; SFX.idle();
  mouse.fire = false; mouse.zoom = false; touchFire = 0; touchBurn = false;
  for (const k in keys) keys[k] = false;
  $('paused').querySelector('.p1').textContent = game.mp ? 'MENU · ROOM STILL LIVE' : 'PAUSED';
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
  SFX.switchSound('view');
  game.view = game.view === 'chase' ? 'cockpit' : 'chase';
  game.snapCam = true;
  document.body.classList.toggle('cockpit-view', game.view === 'cockpit');
  last = performance.now();
}

addEventListener('keydown', (e) => {
  if (game.phase !== 'brief' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (game.phase === 'brief' && (e.code === 'Tab' || e.target.closest?.('button,select,input,summary'))) return;
  if (e.code === 'Tab') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) {
    // holding TAB keeps the FFA scoreboard live while it is open
    if (e.code === 'Tab' && game.showScore) updateScoreboard();
    return;
  }
  if (e.code === 'Tab') {
    if (game.phase === 'fly' || game.phase === 'over') {
      game.showScore = true;
      setScoreboardVisible(true);
    }
  }

  if (game.paused && e.target.closest?.('#mixer') && (e.code==='Enter'||e.code==='Space')) return;
  if (e.code === 'Enter' && document.activeElement && document.activeElement.tagName === 'SELECT') return;
  if (e.code === 'KeyM' && game.phase !== 'brief') {
    SFX.ensure();
    SFX.setMuted(!SFX.muted);
  }
  if (e.code === 'KeyP' && game.phase === 'fly') {
    if (game.paused) resumeGame(); else pauseGame();
  }
  if (e.code === 'KeyC' && game.phase === 'fly' && !game.paused) toggleView();
  if (game.phase === 'fly' && !game.paused) {
    if (e.code === 'KeyR') recenterAim();
    else if (e.code==='KeyJ' && !e.repeat) jam();
    else if (e.code==='KeyZ' && !e.repeat) swarm();
    else if (e.code === 'KeyG' && !e.repeat) fireSalvo();
    else if (e.code === 'KeyF') fireMissile(player);
    else if (e.code === 'KeyQ') cycleMissile(1);
    else if (e.code === 'KeyX') cycleTarget();
    else if (e.code === 'KeyV') deployFlares(player);
    else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') {
      selectMissile(+e.code.slice(5) - 1);
    }
  }
  if (e.code === 'Enter') {
    e.preventDefault();
    if (game.phase === 'brief') { if (document.activeElement !== el.room) startGame(); }
    else if (game.phase === 'over' && game.endShown) { if (game.mp) mpRespawnPlayer(); else startGame(); }
    else if (game.paused) resumeGame();
  }
  if (e.code === 'KeyB' && game.phase === 'over' && game.endShown) enterBrief();
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Tab') { game.showScore = false; setScoreboardVisible(false); }
});
addEventListener('blur', () => {
  keys.Tab = false; game.showScore = false; setScoreboardVisible(false);
});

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
  mouse.zoom = false; mouse.fire = false; touchBurn = false;
  if (game.phase === 'fly' && !game.paused) pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'fly' && !game.paused) pauseGame();
  RES.windowStart = 0; RES.sum = 0; RES.frames = 0; RES.minMs = Infinity; RES.bad = 0; RES.good = 0;
});

$('resumeFlight').onclick = resumeGame;
function mixAudio(){
  SFX.setMix(+$('engineVolume').value/100,+$('effectVolume').value/100);
}
$('engineVolume').oninput=$('effectVolume').oninput=mixAudio;
$('testAudio').onclick=()=>{
  SFX.ensure(); SFX.setMuted(false);
  if(+$('effectVolume').value===0)$('effectVolume').value=100;
  mixAudio(); SFX.rwr(3);
};
$('hangar').onclick = enterBrief;
$('respawnHangar').onclick = enterBrief;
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
  hold('visor',()=>{keys.KeyH=true;},()=>{keys.KeyH=false;});
  hold('scrambleRadar',jam);
  hold('swarm',swarm);
  hold('tb-zoom', () => { mouse.zoom = true; }, () => { mouse.zoom = false; });
  hold('tb-thr-up', () => { player.thr = clamp(player.thr + 0.1, 0.25, 1); });
  hold('tb-thr-dn', () => { player.thr = clamp(player.thr - 0.1, 0.25, 1); });
  hold('tb-ab', () => { touchBurn = true; }, () => { touchBurn = false; });
  tap('tb-view', () => toggleView());
  tap('tb-pause', () => { if (game.paused) resumeGame(); else pauseGame(); });
  tap('tb-gyro', () => gyroTap());
  tap('tb-flr', () => deployFlares(player));
  let turnTimer = 0;
  hold('tb-tgt', () => {
    turnTimer = setTimeout(()=>{ turnTimer=0; keys.KeyT=true; },240);
  }, () => {
    if (turnTimer) { clearTimeout(turnTimer); turnTimer=0; cycleTarget(); }
    keys.KeyT=false;
  });
  // touch scoreboard: tap toggles, so phone pilots can read the FFA table
  tap('tb-score', () => {
    game.showScore = !game.showScore;
    setScoreboardVisible(game.showScore);
    if (game.showScore) updateScoreboard();
  });
  // MSL: quick tap launches; holding it cycles the selected missile type
  {
    const n = $('tb-msl');
    if (n) {
      let t = 0, held = false;
      const stop = (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (!t) return;
        clearTimeout(t); t = 0;
        if (!held) fireMissile(player);
        held = false;
      };
      n.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        try { n.setPointerCapture(e.pointerId); } catch {}
        held = false;
        t = setTimeout(() => { t = 0; held = true; cycleMissile(1); }, 420);
      });
      n.addEventListener('pointerup', stop);
      n.addEventListener('pointercancel', () => { if (t) { clearTimeout(t); t = 0; } held = false; });
      n.addEventListener('lostpointercapture', () => { if (t) { clearTimeout(t); t = 0; fireMissile(player); } held = false; });
      n.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }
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
    // Never displace a live local round for a cosmetic remote tracer.
    if (t.src?.net && (!best || t.life < best.life)) best = t;
  }
  return best;
}
function killTracer(t) {
  t.life = 0;
  pools.tracerInst.setMatrixAt(t.idx, _zeroM);
  pools.tracerInst.instanceMatrix.needsUpdate = true;
}
function clearTracers() { pools.tracerInst.count = 0; for (const t of pools.tracers) killTracer(t); }
function clearPools() {
  pools.smokeInst.count = pools.sparkInst.count = pools.debrisInst.count = 0;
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
  pools.tracerInst.count = Math.max(t.idx+1,pools.tracerInst.count);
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

/* --------------------------------------------- FFA streaks / scoreboard */
const STREAK_LINES = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'KILL FRENZY', 5: 'RAMPAGE' };
function showStreak(n, who) {
  const el = $('streak');
  if (!el) return;
  const line = STREAK_LINES[n] || (n >= 6 ? 'UNSTOPPABLE \u00b7 ' + n + ' KILLS' : null);
  if (!line) return;
  el.innerHTML = '<b>' + line + '</b>' + (who ? ' \u00b7 ' + escapeHTML(who).toUpperCase() + ' DOWN' : '');
  el.classList.remove('hidden', 'pop');
  void el.offsetWidth;      // restart the CSS animation
  el.classList.add('pop');
  clearTimeout(showStreak._t);
  showStreak._t = setTimeout(() => el.classList.add('hidden'), 2900);
}
function announceRemoteKill(rec) {
  if (!game.mp || game.phase === 'brief' || !rec) return;
  const mine = rec.id === mp.selfId;
  if (mine) return; // our own kills announce in killPlane
  const wasDown = !!(rec.last && rec.last.d);
  if (!wasDown) feedAdd(rec.label + ' splashes a hostile.', 'enemy');
  // streak announcement handled by streak field in state packet
}
function scoreboardRows() {
  const rows = [{
    me: true, label: mp.label || 'YOU', jet: player.spec ? player.spec.name : '',
    pts:mp.pts, wins:mp.wins, ast:mp.assists, kills: game.kills, streak: player.streak || 0,
    down: player.dead || player.gone,
  }];
  for (const rec of netPeers.values()) {
    if (!rec.last) continue;
    rows.push({
      me: false, label: rec.label, jet: (PLANES[rec.specId] && PLANES[rec.specId].name) || '',
      pts:rec.last.heat===mp.heat ? rec.last.pts|0 : 0, wins:rec.last.wins|0, ast:rec.last.ast|0,
      kills: rec.kills || 0, streak: rec.streak || 0,
      down: !!rec.last.d, waiting: !rec.last.a,
    });
  }
  rows.sort((a, b) => b.pts-a.pts || b.wins-a.wins || b.kills - a.kills || b.streak - a.streak || (a.label < b.label ? -1 : 1));
  return rows;
}
function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}
function updateScoreboard() {
  const host = $('score');
  if (!host) return;
  const room = $('sc-room');
  $('rules').hidden = !game.mp;
  if (room) room.textContent = mp.joined ? 'ROOM ' + mp.roomId : 'SOLO';
  const box = $('sc-rows');
  if (!box) return;
  const rows = scoreboardRows();
  let html = '';
  const solo = !game.mp;
  rows.forEach((r, i) => {
    if (solo && !r.me) return;
    html += '<div class="sc-row' + (r.me ? ' me' : '') + '">'
      + '<span>' + (i + 1) + '</span>'
      + '<span>' + escapeHTML(r.label).slice(0, 13) + '</span>'
      + '<span>' + escapeHTML(r.jet).slice(0, 14) + '</span>'
      + '<span class="k">' + r.pts + '</span><span>' + r.wins + '</span><span>' + r.ast + '</span>'
      + '<span class="k">' + r.kills + '</span>'
      + '<span class="' + (r.streak >= 3 ? 'streak-hot' : '') + '">' + (r.streak >= 2 ? r.streak + '\u00d7' : '\u2014') + '</span>'
      + '<span class="' + (r.down ? 'state-down' : 'state-up') + '">' + (r.waiting ? 'LOBBY' : r.down ? 'DOWN' : 'UP') + '</span>'
      + '</div>';
  });
  box.innerHTML = html;
}
function setScoreboardVisible(on) {
  const host = $('score');
  if (!host) return;
  if (on) updateScoreboard();
  host.classList.toggle('hidden', !on);
}

function updateTracers(dt, live) {
  let count = 0;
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
    count = t.idx+1;
  }
  pools.tracerInst.count = count;
  if (count) pools.tracerInst.instanceMatrix.needsUpdate = true;
}

/* =========================================== missiles, sensors & countermeasures */
const activeMissiles = [], activeFlares = [];
const mslNodes = [], flareNodes = [];
let launchId = 0;
let ordAssets = null;
const _uFwd = new THREE.Vector3(), _uRight = new THREE.Vector3(), _uUp = new THREE.Vector3();
const _uTo = new THREE.Vector3(), _uDes = new THREE.Vector3(), _uPerp = new THREE.Vector3(), _uLead = new THREE.Vector3();
const _uAB = new THREE.Vector3(), _uAP = new THREE.Vector3(), _uClosest = new THREE.Vector3();
const _zeroV = new THREE.Vector3();

function buildOrdnanceAssets() {
  if (ordAssets) return ordAssets;
  const bodyGeo = new THREE.CylinderGeometry(0.17, 0.17, 2.7, 6);
  const noseGeo = new THREE.ConeGeometry(0.17, 0.75, 6);
  const flameGeo = new THREE.ConeGeometry(0.26, 2.1, 8, 1, true);
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xd7dde3 });
  const noseMat = new THREE.MeshLambertMaterial({ color: 0x2e353e });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,240,1)');
  grad.addColorStop(0.25, 'rgba(255,236,150,0.98)');
  grad.addColorStop(0.55, 'rgba(255,160,60,0.55)');
  grad.addColorStop(1, 'rgba(255,120,30,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const flareTex = new THREE.CanvasTexture(cv);
  flareTex.colorSpace = THREE.SRGBColorSpace;
  ordAssets = { bodyGeo, noseGeo, flameGeo, bodyMat, noseMat, flameMat, flareTex };
  return ordAssets;
}
function allocMissileNode() {
  const A = buildOrdnanceAssets();
  let node = mslNodes.find((n) => !n.busy);
  if (!node) {
    if (mslNodes.length >= 112) return null;
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(A.bodyGeo, A.bodyMat); body.rotation.x = Math.PI / 2; mesh.add(body);
    const nose = new THREE.Mesh(A.noseGeo, A.noseMat); nose.rotation.x = -Math.PI / 2; nose.position.z = -1.72; mesh.add(nose);
    const flame = new THREE.Mesh(A.flameGeo, A.flameMat.clone());
    flame.rotation.x = Math.PI / 2; flame.position.z = 2.35; mesh.add(flame);
    mesh.visible = false; mesh.scale.setScalar(1.45);
    scene.add(mesh);
    node = { mesh, flame, busy: false, i: mslNodes.length };
    mslNodes.push(node);
  }
  node.busy = true;
  node.mesh.visible = false;
  return node;
}
function releaseMissileNode(mis) {
  if (mis.node) { mis.node.busy = false; mis.node.mesh.visible = false; mis.node = null; }
  mis.mesh = null;
}
function allocFlareNode() {
  const A = buildOrdnanceAssets();
  let node = flareNodes.find((n) => !n.busy);
  if (!node) {
    if (flareNodes.length >= 112) return null;
    const mat = new THREE.SpriteMaterial({ map: A.flareTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false; scene.add(sprite);
    node = { sprite, busy: false, i: flareNodes.length };
    flareNodes.push(node);
  }
  node.busy = true; node.sprite.visible = false;
  return node;
}
function clearOrdnance() {
  for (const m of activeMissiles) { m.alive = false; releaseMissileNode(m); }
  activeMissiles.length = 0;
  for (const f of activeFlares) { f.alive = false; if (f.node) { f.node.busy = false; f.node.sprite.visible = false; } }
  activeFlares.length = 0;
}
function selectedMissile(e) {
  const ms = e && e.tune ? e.tune.missiles : null;
  if (!ms || !ms.length) return null;
  return ms[clamp(e.mslSel || 0, 0, ms.length - 1)] || null;
}
function missileTargetable(e) {
  return !!e && !e.dead && !e.gone && !e.inactive && e.hull > 0;
}
function foesOf(src) {
  return src && src.team === 'enemy' ? [player, ...allies] : enemies;
}
function lockRangeFor(src, tgt, m) {
  if (!tgt) return 0;
  const rcs = Math.max(0.18, (tgt.tune && tgt.tune.rcs) || 1);
  if (!m || m.radar || m.semi) {
    const max=Math.min(m?.lockRange||10500, 7200+3200*rcs);
    return max*(.32+.68*compFrac(src,'radar'))*(tgt.jamT>0?.24:1)*(src.jamT>0?.55:1);
  }
  let heat = 1;
  if (tgt.burn) heat += 0.28; else if (tgt.thr > 0.9) heat += 0.10;
  return m.lockRange * heat;
}
function canLockTarget(src, tgt, m, cone, range) {
  if (!missileTargetable(tgt)) return false;
  _uTo.subVectors(tgt.pos, src.pos);
  const d = _uTo.length();
  if (d > range || d < 1) return false;
  _uFwd.set(0, 0, -1).applyQuaternion(src.quat);
  return _uTo.dot(_uFwd) / d >= Math.cos(cone);
}
function stepLockObj(lock, tgt, ok, time, dt) {
  if (ok && tgt) {
    if (lock.tgt !== tgt) { lock.tgt = tgt; lock.prog = 0; }
    const was = lock.prog;
    lock.prog = Math.min(1, lock.prog + dt / Math.max(0.12, time));
    if (was < 1 && lock.prog >= 1) return 2;
    if (was === 0 && lock.prog > 0) return 1;
    return 0;
  }
  if (lock.tgt !== tgt && lock.prog <= 0) lock.tgt = null;
  if (lock.prog > 0) lock.prog = Math.max(0, lock.prog - dt * 2.6);
  if (lock.prog <= 0) lock.tgt = null;
  return 0;
}
function currentLock(e) {
  const m = selectedMissile(e);
  if (!m) return { tgt: null, prog: 0, m: null };
  const L = (m.radar || m.semi) ? e.radarLock : e.irLock;
  if (!L) return { tgt: null, prog: 0, m };
  if (m.mclass === 'IR' && L.mslId && L.mslId !== m.id) return { tgt: null, prog: 0, m };
  return { tgt: L.tgt, prog: L.prog || 0, m };
}
// Separate tracks keep building even when cycling the primary or using IR.
const salvo = [];
const salvoButton = $('salvo');
function cue(msg) {game.mslEvent=msg; game.mslEventT=game.time;}
function jam() {
  if (!player.tune.jet || player.dead || game.phase!=='fly' || game.paused || player.jamCD>0) return;
  SFX.switchSound('jam');
  player.jamT=4;player.jamCD=21;cue('ECM ON · RADAR LIMITED');
  SFX.lock(1);
}
function swarm() {
  if (!player.tune.jet || player.dead || game.phase!=='fly' || game.paused) return;
  if (!player.pods) return cue('REARM AT CYAN RING');
  if (player.mslCd>0) return cue('LAUNCHER CYCLING');
  const targets=enemies.filter(e=>e.track>=1 && canLockTarget(player,e,null,.72,Math.min(4900,lockRangeFor(player,e,null))));
  if (!targets.length) return cue('SWARM · NEED TRACK WITHIN 4.9 KM');
  targets.sort((a,b)=>a===game.hudTarget?-1:b===game.hudTarget?1:player.pos.distanceToSquared(a.pos)-player.pos.distanceToSquared(b.pos));
  let n=0;
  for(let j=0;j<5;j++) if(releaseMissile(player,MISSILES.swarm,-1,targets[j%targets.length],false,j+1)) n++;
  if(n){player.pods--;player.mslCd=3.8;cue('SWARM ×'+n+' · '+Math.min(targets.length,n)+' TARGETS');}
}
function scanContacts(dt) {
  salvo.length = 0;
  const i = player.arhIndex;
  if (!(i >= 0)) return;
  const m = player.tune.missiles[i];
  for (const e of enemies) {
    const inBeam = canLockTarget(player,e,m,.72,lockRangeFor(player,e,m)) &&
      player.pos.distanceToSquared(e.pos) > 220*220;
    e.track = inBeam ? Math.min(1,(e.track || 0) + dt/1.15) : Math.max(0,(e.track || 0)-dt*3);
    if (inBeam && e.track >= 1) salvo.push(e);
  }
  const focus = game.hudTarget;
  salvo.sort((a,b)=>a===focus ? -1 : b===focus ? 1 :
    a.pos.distanceToSquared(player.pos)-b.pos.distanceToSquared(player.pos));
  salvo.length = Math.min(salvo.length,3,player.mslAmmo[i]);
}
function fireSalvo() {
  if (game.phase !== 'fly' || game.paused || player.dead || player.arhIndex < 0) return;
  scanContacts(0);
  const idx = player.arhIndex, m = player.tune.missiles[idx];
  game.mslEventT = game.time;
  if (player.mslCd > 0) { game.mslEvent = 'LAUNCHER CYCLING'; return; }
  if (salvo.length < 2) {
    game.mslEvent = player.mslAmmo[idx] < 2 ? 'NEED 2 ARH' : 'FACE 2+ TARGETS FOR 1.2 S';
    return;
  }
  let count = 0;
  for (const target of salvo) {
    if (releaseMissile(player,m,idx,target,false,++count)) continue;
    count--; break;
  }
  if (count) { player.mslCd = 2.6; game.mslEvent = 'SALVO ×' + count + ' AWAY'; }
  salvo.length = 0;
}
salvoButton.addEventListener('pointerdown', e=>{
  e.preventDefault(); e.stopPropagation(); fireSalvo();
});
function updatePlayerLock(dt) {
  scanContacts(dt);
  game.targetHold = Math.max(0, (game.targetHold || 0) - dt);
  if (player.mslCd > 0) player.mslCd = Math.max(0, player.mslCd - dt);
  if (player.flareCd > 0) player.flareCd = Math.max(0, player.flareCd - dt);
  const m = selectedMissile(player);
  const ht = (game.hudTarget && missileTargetable(game.hudTarget)) ? game.hudTarget : null;
  const R = player.radarLock, I = player.irLock;
  const radarOK = !!ht && canLockTarget(player, ht, null, 0.72, lockRangeFor(player,ht,null));
  if(!radarOK && ht?.jamT>0) R.prog=0;
  stepLockObj(R, ht, radarOK, 1.15, dt);
  if(m?.semi && ht && player.pos.distanceToSquared(ht.pos)>m.range*m.range) R.prog=0;
  if (m && m.mclass === 'IR') {
    if (I.mslId !== m.id) { I.mslId = m.id; I.tgt = null; I.prog = 0; }
    const irOK = !!ht && canLockTarget(player, ht, m, (keys.KeyH || game.view==='cockpit')?1.38:m.lockCone, lockRangeFor(player, ht, m));
    stepLockObj(I, ht, irOK, m.lockTime, dt);
  } else {
    I.mslId = '';
    stepLockObj(I, null, false, 1, dt);
  }
  const cl = currentLock(player);
  player.lockTgt = cl.tgt; player.lockProg = cl.prog; player.lockKind = m ? m.mclass : '';
  const was = player._lockSndProg || 0;
  if (cl.prog >= 1 && was < 1) {
    SFX.lock(2);
    game.mslEvent = (m ? m.mclass : '') + ' LOCK'; game.mslEventT = game.time;
  } else if (cl.prog > 0 && was === 0) SFX.lock(1);
  player._lockBeep = (player._lockBeep || 0) - dt;
  if (cl.prog > 0 && cl.prog < 1 && player._lockBeep <= 0) { player._lockBeep = 0.30; SFX.lock(1); }
  player._lockSndProg = cl.prog;
}
function cycleTarget() {
  if (game.phase !== 'fly' || game.paused) return;
  const cands = enemies.filter(missileTargetable);
  if (!cands.length) return;
  let i = cands.indexOf(game.hudTarget);
  i = (i + 1) % cands.length;
  game.hudTarget = cands[i];
  game.targetHold = 5.5;
  if (player.radarLock.tgt !== game.hudTarget) { player.radarLock.prog = 0; player.radarLock.tgt = null; }
  if (player.irLock.tgt !== game.hudTarget) { player.irLock.prog = 0; player.irLock.tgt = null; }
  player.lockProg = 0; player.lockTgt = null; player._lockSndProg = 0;
  SFX.lock(0);
}
function cycleMissile(dir) {
  if (game.phase === 'brief') return;
  const ms = player.tune.missiles;
  if (!ms || !ms.length) return;
  const n = ms.length, d = dir == null ? 1 : (dir < 0 ? -1 : 1);
  let i = clamp(player.mslSel || 0, 0, n - 1);
  for (let k = 0; k < n; k++) {
    i = (i + d + n) % n;
    if ((player.mslAmmo[i] || 0) > 0) break;
  }
  if (i === player.mslSel) return;
  player.mslSel = i;
  player.irLock.tgt = null; player.irLock.prog = 0; player.irLock.mslId = '';
  player.lockProg = 0; player.lockTgt = null; player._lockSndProg = 0;
  game.mslEvent = ms[i].short.toUpperCase() + ' SELECTED'; game.mslEventT = game.time;
  SFX.lock(0);
}
function selectMissile(idx) {
  if (game.phase === 'brief') return;
  const ms = player.tune.missiles;
  if (!ms || idx < 0 || idx >= ms.length) return;
  if (idx === player.mslSel) return;
  player.mslSel = idx;
  player.irLock.tgt = null; player.irLock.prog = 0; player.irLock.mslId = '';
  player.lockProg = 0; player.lockTgt = null; player._lockSndProg = 0;
  game.mslEvent = ms[idx].short.toUpperCase() + ' SELECTED'; game.mslEventT = game.time;
  SFX.lock(0);
}

/* ------------------------------------------------------------- flares / decoys */
function spawnFlareAt(x, y, z, vx, vy, vz) {
  const node = allocFlareNode();
  if (!node) return null;
  const f = { alive: true, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(vx, vy, vz), life: 2.8, maxLife: 2.8, smokeT: 0, node, i: node.i };
  node.sprite.position.copy(f.pos);
  node.sprite.scale.setScalar(4.5);
  node.sprite.material.opacity = 1;
  node.sprite.visible = true;
  activeFlares.push(f);
  return f;
}
function deployFlares(e) {
  if (!e || e.dead || e.gone || e.net || !e.tune || !e.tune.jet) return false;
  if (e === player && (game.phase !== 'fly' || game.paused)) return false;
  if ((e.flareMax || 0) <= 0) return false;
  if ((e.flareCd || 0) > 0) return false;
  if ((e.flares || 0) <= 0) {
    if (e === player) { game.mslEvent = 'NO FLARES'; game.mslEventT = game.time; }
    return false;
  }
  const n = Math.min(2, e.flares);
  e.flares -= n;
  e.flareCd = 1.15;
  _uFwd.set(0, 0, -1).applyQuaternion(e.quat);
  _uRight.set(1, 0, 0).applyQuaternion(e.quat);
  _uUp.set(0, 1, 0).applyQuaternion(e.quat);
  const made = [];
  for (let i = 0; i < n; i++) {
    const side = (i === 0 ? -1 : 1) * (11 + Math.random() * 7);
    const bx = e.pos.x - _uFwd.x * 2.5 - _uUp.x * 1.4 + _uRight.x * side;
    const by = e.pos.y - _uFwd.y * 2.5 - _uUp.y * 1.4 + _uRight.y * side;
    const bz = e.pos.z - _uFwd.z * 2.5 - _uUp.z * 1.4 + _uRight.z * side;
    const f = spawnFlareAt(bx, by, bz,
      e.vel.x * 0.55 - _uFwd.x * 11 + _uRight.x * side + rnd(-2, 2),
      e.vel.y * 0.55 - _uFwd.y * 11 - 7 + rnd(-2, 2),
      e.vel.z * 0.55 - _uFwd.z * 11 + _uRight.z * side + rnd(-2, 2));
    if (f) made.push(f);
  }
  const dPl = e.pos.distanceTo(player.pos);
  if (e === player || dPl < 1700) SFX.flare();
  if (e === player && game.mp && made.length) {
    const p0 = made[0].pos;
    mp.sendEv({ k: 'flare', v: made[0].vel.toArray(), p: [Math.round(p0.x * 100) / 100, Math.round(p0.y * 100) / 100, Math.round(p0.z * 100) / 100] });
  }
  seduceMissilesByFlares(e, made);
  if (e === player) { game.mslEvent = 'FLARES + CHAFF'; game.mslEventT = game.time; }
  return true;
}
function seduceMissilesByFlares(target, flares) {
  if (!flares || !flares.length) return 0;
  const valid = flares.filter((f) => f && f.alive);
  if (!valid.length) return 0;
  let n = 0;
  for (const m of activeMissiles) {
    if (!m.alive || m.cosmetic || m.mode !== 'track' || m.target !== target) continue;
    // Each press releases flares plus chaff. Radar decoys work best
    // while crossing the missile's path. A hot engine resists IR decoys.
    const ir = m.m.mclass === 'IR';
    const cross = 1 - Math.abs(m.dir.dot(target.vel) / Math.max(1,target.vel.length()));
    const d=m.pos.distanceTo(target.pos);
    if (d>3200 || d<85) continue;
    const timing=d<360?.45:d>1900?.55:1;
    const heat=target.burn?.36:target.thr>.9?.78:1;
    const chance=(ir?m.m.flare*(.57+.28*cross)*heat:.12+.52*cross+(target.jamT>0?.2:0))*timing;
    const repeat=m.fooledAttempts||0;
    m.fooledAttempts=repeat+1;
    if (Math.random() < chance/(1+repeat*.85)) {
      m.mode = 'decoy';
      m.decoy = valid[Math.floor(Math.random() * valid.length)];
      m.decoyed = true;
      if (game.mp && m.uid) mp.sendEv({ k: 'break', uid: m.uid, tgt:target.peerId });
      n++;
      if (m.src === player) { game.mslEvent = m.m.short.toUpperCase() + ' DECOYED'; game.mslEventT = game.time; }
      else if (target === player) { game.mslEvent = 'MISSILE DECOYED'; game.mslEventT = game.time; SFX.rwr(0); }
    }
  }
  return n;
}
function updateFlares(dt) {
  for (let i = activeFlares.length - 1; i >= 0; i--) {
    const f = activeFlares[i];
    f.life -= dt;
    if (f.life <= 0 || f.pos.y <= 1.6 || !f.alive) {
      f.alive = false;
      if (f.node) { f.node.busy = false; f.node.sprite.visible = false; f.node = null; }
      activeFlares.splice(i, 1);
      continue;
    }
    f.vel.multiplyScalar(Math.exp(-dt * 1.1));
    f.vel.y -= 3.2 * dt;
    f.pos.addScaledVector(f.vel, dt);
    f.smokeT -= dt;
    if (f.smokeT <= 0) { f.smokeT = 0.055; emitSmoke(pools, f.pos.x, f.pos.y, f.pos.z, false); }
    const k = f.life / f.maxLife;
    f.node.sprite.position.copy(f.pos);
    f.node.sprite.scale.setScalar(4.0 + 3.6 * k + Math.sin(game.time * 42 + f.i * 1.7) * 0.45);
    f.node.sprite.material.opacity = clamp(k * 2.4, 0.05, 1);
  }
}

/* ------------------------------------------------------------- missile flight */
function guideMissile(mis, tgtPos, tgtVel, turn, dt, leadK) {
  _uTo.subVectors(tgtPos, mis.pos);
  const d = _uTo.length();
  if (d < 1e-3) return d;
  if (leadK > 0) {
    const lt = Math.min(1.5, d / Math.max(160, mis.speed)) * leadK;
    _uLead.copy(tgtPos).addScaledVector(tgtVel, lt);
    _uDes.subVectors(_uLead, mis.pos);
  } else _uDes.copy(_uTo);
  if (_uDes.lengthSq() < 1e-8) return d;
  _uDes.normalize();
  const dot = clamp(mis.dir.dot(_uDes), -1, 1);
  if (dot < 0.999999) {
    const maxA = turn * dt * (mis.m.id==='swarm' && mis.age<.36 ? .16 : 1);
    const ang = Math.acos(dot);
    if (ang <= maxA) mis.dir.copy(_uDes);
    else {
      _uPerp.copy(_uDes).addScaledVector(mis.dir, -dot);
      const pl = _uPerp.length();
      if (pl > 1e-6) {
        _uPerp.divideScalar(pl);
        mis.dir.multiplyScalar(Math.cos(maxA)).addScaledVector(_uPerp, Math.sin(maxA)).normalize();
      }
    }
  }
  return d;
}
function advanceMissile(mis, dt) {
  const m = mis.m;
  const k = mis.age < (m.boost || 0.4) + 0.5 ? 4.2 : 2.0;
  mis.speed += (m.speed - mis.speed) * (1 - Math.exp(-dt * k));
  mis.prev.copy(mis.pos);
  mis.vel.copy(mis.dir).multiplyScalar(mis.speed);
  mis.pos.addScaledVector(mis.vel, dt);
}
function acquireMissileTarget(mis, range, cosCone) {
  const foes = foesOf(mis.src || { team: mis.team });
  let best = null, bestScore = -Infinity;
  for (const f of foes) {
    if (!missileTargetable(f)) continue;
    _uTo.subVectors(f.pos, mis.pos);
    const d = _uTo.length();
    if (d > range || d < 1 || (mis.m.radar && f.jamT>0 && d>1200)) continue;
    const dot = _uTo.dot(mis.dir) / d;
    if (dot < cosCone) continue;
    let score = dot * 2.2 - d / range;
    if (f === mis.intended) score += 1.1;
    if (score > bestScore) { bestScore = score; best = f; }
  }
  return best;
}
function pointSegDist2(p, a, b) {
  _uAB.subVectors(b, a); _uAP.subVectors(p, a);
  const l2 = _uAB.lengthSq();
  const t = l2 > 0 ? clamp(_uAP.dot(_uAB) / l2, 0, 1) : 0;
  _uClosest.copy(a).addScaledVector(_uAB, t);
  return _uClosest.distanceToSquared(p);
}
function launchEntityMissile(src, m, idx, tgt, opts) {
  const node = allocMissileNode();
  if (!node) return null;
  opts = opts || {};
  _uFwd.set(0, 0, -1).applyQuaternion(src.quat);
  _uRight.set(1, 0, 0).applyQuaternion(src.quat);
  _uUp.set(0, 1, 0).applyQuaternion(src.quat);
  const side = opts.rail ? [-2.4,2.4,0,-3.6,3.6][opts.rail-1] : ((src.slot || 0) % 2 ? -1 : 1) * 0.95;
  const pos = new THREE.Vector3().copy(src.pos)
    .addScaledVector(_uFwd, src.spec.length * 0.42 + 1.5)
    .addScaledVector(_uRight, side).addScaledVector(_uUp, -0.35);
  const dir = _uFwd.clone().normalize();
  if(m.id==='swarm') dir.addScaledVector(_uRight,side*.115).addScaledVector(_uUp,(opts.rail%2?.14:-.14)).normalize();
  const speed0 = Math.min(m.speed * 0.82, Math.max(115, src.speed * 0.78));
  const mis = {
    alive: true, node, mesh: node.mesh, m,
    pos, prev: pos.clone(), vel: dir.clone().multiplyScalar(speed0), dir, speed: speed0,
    src, team: src.team, target: opts.unlocked ? null : tgt, intended: tgt, salvo: !!opts.rail, unlocked: !!opts.unlocked,
    mode: 'track', decoy: null, decoyed: false, semiLost: false,
    age: 0, life: m.life + 1.5, armTime: m.armTime, smokeT: 0,
    cosmetic: false, remote: false,
  };
  node.mesh.position.copy(pos);
  node.mesh.quaternion.setFromUnitVectors(FWD, dir);
  node.flame.material.color.setHex(m.color || 0x9fd4ff);
  node.flame.scale.set(1, 1, 1);
  node.mesh.visible = true;
  activeMissiles.push(mis);
  return mis;
}
function spawnRemoteMissileVisual(mId, p, v, tgtIsMe) {
  const d = MISSILES[mId];
  if (!Object.hasOwn(MISSILES,mId) || !validVector(p) || !validVector(v)) return null;
  const node = allocMissileNode();
  if (!node) return null;
  const m = Object.assign({ id: mId }, d);
  const pos = new THREE.Vector3(+p[0] || 0, +p[1] || 0, +p[2] || 0);
  const vel = new THREE.Vector3(v ? +v[0] || 0 : 0, v ? +v[1] || 0 : 0, v[2]);
  const sp = Math.max(90, vel.length());
  if (vel.lengthSq() < 1) vel.set(0, 0, -sp);
  const dir = vel.clone().normalize();
  const mis = {
    alive: true, node, mesh: node.mesh, m,
    pos, prev: pos.clone(), vel: dir.clone().multiplyScalar(sp), dir, speed: sp,
    src: null, team: 'enemy', target: tgtIsMe ? player : null, intended: null, unlocked: false,
    mode: 'track', decoy: null, decoyed: false, semiLost: false,
    age: 0, life: m.life + 1.5, armTime: 99, smokeT: 0,
    cosmetic: true, remote: true,
  };
  node.mesh.position.copy(pos);
  node.mesh.quaternion.setFromUnitVectors(FWD, dir);
  node.flame.material.color.setHex(m.color || 0x9fd4ff);
  node.mesh.visible = true;
  activeMissiles.push(mis);
  return mis;
}
function detonateMissile(mis, hitEnt) {
  if (!mis.alive) return;
  mis.alive = false;
  if (mis.uid && !mis.remote && game.mp) mp.sendEv({ k:'end', uid:mis.uid });
  const pos = mis.pos;
  if (hitEnt) {
    explodeAt(pos, true);
    if (!mis.cosmetic) {
      const weapon = { id: mis.m.id, name: mis.m.name, kind: 'missile', dmg: mis.m.dmg, cal: 0 };
      if (hitEnt.net) hitNetRemote(hitEnt, pos, weapon);
      else hitPlane(hitEnt, pos, weapon, mis.src);
      if (mis.src === player) { game.mslEvent = 'MISSILE HIT'; game.mslEventT = game.time; }
    }
  } else if (mis.cosmetic) {
    burstSparks(pools, pos, 4);
    for (let i = 0; i < 2; i++) emitSmoke(pools, pos.x + rnd(-2, 2), pos.y + rnd(-2, 2), pos.z + rnd(-2, 2), true);
  } else {
    burstSparks(pools, pos, 7);
    for (let i = 0; i < 3; i++) emitSmoke(pools, pos.x + rnd(-2, 2), pos.y + rnd(-2, 2), pos.z + rnd(-2, 2), true);
    if (pos.distanceTo(player.pos) < 3800) SFX.boom(0.55);
  }
  releaseMissileNode(mis);
}
function drawMissile(mis, dt) {
  if (!mis.mesh) return;
  mis.mesh.position.copy(mis.pos);
  mis.mesh.quaternion.setFromUnitVectors(FWD, mis.dir);
  mis.smokeT -= dt;
  if (mis.smokeT <= 0) {
    mis.smokeT = mis.age>2 ? .24 : mis.m.id==='swarm' ? .09 : mis.cosmetic ? .06 : .035;
    emitSmoke(pools, mis.pos.x, mis.pos.y, mis.pos.z, false);
  }
  const b = mis.m.boost || 0.4;
  const fl = mis.node.flame;
  fl.scale.set(1, 0.8 + 0.35 * Math.sin(game.time * 52 + mis.node.i) + (mis.age < b ? 0.55 : 0), 1);
}
function stepMissile(mis, dt) {
  const m = mis.m;
  mis.age += dt;
  if (mis.age > mis.life) { detonateMissile(mis, null); return; }
  if (mis.mode === 'decoy') {
    const fl = mis.decoy;
    if (!fl || !fl.alive) { detonateMissile(mis, null); return; }
    guideMissile(mis, fl.pos, _zeroV, m.turn, dt, 0);
    advanceMissile(mis, dt);
    if (mis.pos.distanceTo(fl.pos) < 16) { detonateMissile(mis, null); return; }
    drawMissile(mis, dt);
    return;
  }
  if (mis.cosmetic) {
    const tgt = mis.target;
    if (tgt && missileTargetable(tgt)) {
      const d = guideMissile(mis, tgt.pos, tgt.vel, m.turn, dt, m.mclass === 'IR' ? .55 : .75);
      advanceMissile(mis, dt);
      if (d < 28 || mis.pos.distanceTo(tgt.pos) < 28) { detonateMissile(mis, null); return; }
    } else advanceMissile(mis, dt);
    drawMissile(mis, dt);
    return;
  }
  let tgt = mis.target;
  if (tgt && !missileTargetable(tgt)) { tgt = null; mis.target = null; }
  if(tgt && m.radar && tgt.jamT>0 && !mis.jamChecked && mis.pos.distanceTo(tgt.pos)>1200){
    mis.jamChecked=true;
    if(Math.random()<(m.id==='swarm'?.72:.52)){
      if(mis.uid) mp.sendEv({k:'break',uid:mis.uid,tgt:tgt.peerId});
      if(mis.src===player) cue('ECM · TRACK LOST');
      detonateMissile(mis,null);return;
    }
  }
  if (!tgt && mis.salvo) { detonateMissile(mis,null); return; }
  if (!tgt) {
    if (m.mclass === 'ARH') {
      if (mis.age >= 0.4) {
        const nt = acquireMissileTarget(mis, mis.unlocked ? 3800 : 2900, 0.72);
        if (nt) { mis.target = nt; tgt = nt; mis.unlocked = false; }
      }
    } else if (m.mclass === 'IR') {
      const nt = acquireMissileTarget(mis, 1500, 0.6);
      if (nt) { mis.target = nt; tgt = nt; }
    }
  }
  if (tgt && m.semi) {
    const sh = mis.src;
    const supported = !!(sh && !sh.dead && sh.radarLock && sh.radarLock.tgt === tgt && sh.radarLock.prog >= 0.72);
    if (!supported) { mis.semiLost = true; mis.target = null; tgt = null; }
  }
  // A seeker that overshoots cannot loop back indefinitely.
  if (tgt && mis.age > .5 && _uTo.subVectors(tgt.pos,mis.pos).dot(mis.dir) < -18) {
    detonateMissile(mis,null); return;
  }
  if (mis.uid && mis.reported !== tgt) {
    mis.reported = tgt;
    mp.sendEv({k:'track',uid:mis.uid,tgt:tgt?.peerId || null});
  }
  if (tgt) guideMissile(mis, tgt.pos, tgt.vel, m.turn, dt, m.mclass === 'IR' ? 0.55 : 0.75);
  advanceMissile(mis, dt);
  if (mis.pos.y <= 2.2 || terrainHit(mis)) { detonateMissile(mis, null); return; }
  if (mis.age >= m.armTime) {
    const foes = foesOf(mis.src || { team: mis.team });
    let hit = null, bestD2 = Infinity;
    for (const f of foes) {
      if (!missileTargetable(f)) continue;
      if (mis.salvo && f !== tgt) continue;
      const hr = m.proximity + f.tune.hitRadius * 0.55;
      const d2 = pointSegDist2(f.pos, mis.prev, mis.pos);
      if (d2 <= hr * hr && d2 < bestD2) { bestD2 = d2; hit = f; }
    }
    if (hit) { detonateMissile(mis, hit); return; }
  }
  drawMissile(mis, dt);
}
function updateMissiles(dt) {
  for (let i = activeMissiles.length - 1; i >= 0; i--) {
    const mis = activeMissiles[i];
    if (!mis.alive) { activeMissiles.splice(i, 1); continue; }
    stepMissile(mis, dt);
    if (!mis.alive) activeMissiles.splice(i, 1);
  }
}
function computeThreat() {
  game.incoming = 0;
  if (player.dead || player.gone) return 0;
  let level = 0, nearest = Infinity;
  for (const m of activeMissiles) {
    if (!m.alive || m.mode !== 'track' || m.team === player.team) continue;
    if (m.target !== player) continue;
    game.incoming++;
    const d = m.pos.distanceTo(player.pos);
    if (d < nearest) {
      const dx=m.pos.x-player.pos.x, dz=m.pos.z-player.pos.z;
      const bearing=Math.atan2(dx,-dz)-player.hdg;
      game.threatClock=(Math.round(bearing*12/TAU)+24)%12 || 12;
      nearest=d; game.threatKind=m.m.mclass === 'IR' ? 'IR' : 'RADAR'; }
    if (d < 1300 || m.age > 2.2) level = 2; else level = Math.max(level, 1);
  }
  return level;
}

function fireMissile(e) {
  if (!e || e.dead || e.gone || e.net) return false;
  const isP = e === player;
  if (isP && (game.phase !== 'fly' || game.paused)) return false;
  const ms = e.tune.missiles;
  if (!ms || !ms.length) { if (isP) { game.mslEvent = 'NO MISSILES'; game.mslEventT = game.time; } return false; }
  if ((e.mslCd || 0) > 0) return false;
  const idx = clamp(e.mslSel || 0, 0, ms.length - 1);
  const m = ms[idx];
  if ((e.mslAmmo[idx] || 0) <= 0) {
    if (isP) { game.mslEvent = 'NO ' + m.short.toUpperCase() + ' LEFT'; game.mslEventT = game.time; }
    return false;
  }
  const tgt = isP ? game.hudTarget : e.aiTarget;
  if (!tgt || !missileTargetable(tgt)) {
    if (isP) { game.mslEvent = 'NO TARGET'; game.mslEventT = game.time; }
    return false;
  }
  const dist = e.pos.distanceTo(tgt.pos);
  const radarLocked = !!(e.radarLock && e.radarLock.tgt === tgt && e.radarLock.prog >= 1);
  const irLocked = !!(e.irLock && e.irLock.tgt === tgt && e.irLock.prog >= 1 && e.irLock.mslId === m.id);
  const isARH = m.mclass === 'ARH' || m.fireForget || (m.radar && !m.semi);
  let unlocked = false;
  if (isP) {
    if (m.semi) {
      if (!radarLocked) { game.mslEvent = 'NO RADAR LOCK'; game.mslEventT = game.time; return false; }
    } else if (m.mclass === 'IR') {
      if (!irLocked) { game.mslEvent = 'NO SEEKER LOCK'; game.mslEventT = game.time; return false; }
    } else if (isARH) {
      unlocked = !radarLocked;
    }
    if (dist > (m.semi ? m.range : Math.max(m.range,lockRangeFor(e,tgt,m)))) {
      game.mslEvent = 'OUT OF RANGE'; game.mslEventT = game.time; return false;
    }
  } else {
    if (m.mclass === 'IR' && !((e.aiMslT || 0) >= m.lockTime * 1.05)) return false;
    if ((m.semi || m.radar) && !radarLocked) return false;
    if (dist < 240 || dist > Math.min(m.range * 1.05, lockRangeFor(e, tgt, m) * 1.05)) return false;
  }
  return releaseMissile(e,m,idx,tgt,unlocked,0);
}
function releaseMissile(e,m,idx,tgt,unlocked,rail) {
  const isP = e===player;
  if(idx>=0) e.mslAmmo[idx]--;
  e.mslCd = isP ? 0.85 : 1.1;
  const mis = launchEntityMissile(e, m, idx, tgt, { unlocked, rail });
  if (!mis) { if(idx>=0) e.mslAmmo[idx]++; e.mslCd = 0; return false; }
  if (rail < 2 && (isP || e.pos.distanceTo(player.pos) < 2600)) SFX.missile();
  if (isP) {
    game.launches++;
    game.kick = Math.min(1, game.kick + 0.38);
    game.shake = Math.min(1, game.shake + 0.22);
    game.mslEvent = m.short.toUpperCase() + ' AWAY'; game.mslEventT = game.time;
    if (game.mp) {
      mis.uid = ++launchId;
      mis.reported = mis.target;
      mp.sendEv({
        k: 'msl', uid: mis.uid, m: m.id,
        p: [Math.round(mis.pos.x * 100) / 100, Math.round(mis.pos.y * 100) / 100, Math.round(mis.pos.z * 100) / 100],
        v: [Math.round(mis.vel.x * 100) / 100, Math.round(mis.vel.y * 100) / 100, Math.round(mis.vel.z * 100) / 100],
        tgt: mis.target?.peerId || null,
      });
    }
  }
  return true;
}

function updateAILock(e, dt, tgt, noseDot, dist) {
  if ((e.mslCd || 0) > 0) e.mslCd = Math.max(0, e.mslCd - dt);
  if ((e.flareCd || 0) > 0) e.flareCd = Math.max(0, e.flareCd - dt);
  const ms = e.tune.missiles;
  if (!e.radarLock) e.radarLock = { tgt: null, prog: 0 };
  if (!ms || !ms.length || !missileTargetable(tgt)) {
    stepLockObj(e.radarLock, null, false, 1, dt);
    e.aiMslT = 0; e.aiMslId = '';
    return;
  }
  const radarRange = lockRangeFor(e,tgt,null);
  const radarOK = dist <= radarRange && noseDot >= Math.cos(0.72);
  stepLockObj(e.radarLock, tgt, radarOK, 0.95, dt);
  if (e.aiStart===undefined) e.aiStart=0;
  if (game.time<e.aiStart) return;
  const pref = dist > 2600 ? ['ARH', 'SARH', 'IR'] : ['IR', 'ARH', 'SARH'];
  let pick = -1, pickM = null;
  if (radarOK || noseDot>.91) {
    for (const cls of pref) {
      for (let i = 0; i < ms.length && pick < 0; i++) {
        const m = ms[i];
        if ((e.mslAmmo[i] || 0) <= 0) continue;
        if (cls === 'IR' && m.mclass !== 'IR') continue;
        if (cls === 'ARH' && m.mclass !== 'ARH') continue;
        if (cls === 'SARH' && m.mclass !== 'SARH') continue;
        const rng = Math.min(m.range * 0.9, lockRangeFor(e, tgt, m) * 0.92);
        if (dist < 280 || dist > rng) continue;
        if (noseDot < Math.cos(m.lockCone * 0.9)) continue;
        pick = i; pickM = m;
      }
      if (pick >= 0) break;
    }
  }
  if (pick < 0 || !pickM) { e.aiMslT = Math.max(0, (e.aiMslT || 0) - dt * 0.7); e.aiMslId = ''; return; }
  if (e.aiMslId !== pickM.id) { e.aiMslId = pickM.id; e.aiMslT = 0; }
  if (!radarOK && pickM.mclass!=='IR') { e.aiMslT = Math.max(0, (e.aiMslT || 0) - dt * 0.7); return; }
  e.aiMslT = (e.aiMslT || 0) + dt;
  if (e.aiMslT < pickM.lockTime * 1.08 || (e.mslCd || 0) > 0) return;
  const prevSel = e.mslSel;
  e.mslSel = pick; e.aiTarget = tgt;
  if (tgt===player && activeMissiles.filter(m=>m.target===player && m.mode==='track').length>=2) return;
  if (fireMissile(e)) {
    e.mslCd = Math.max(4.2, 7.4 + rnd(0, 4.5) - (e.tune.skill || 0.8) * 2.2);
    e.aiMslT = 0; e.aiMslId = '';
    if (tgt === player && game.mode === 'duel') feedAdd(e.label + ' launches ' + pickM.short + '.', 'enemy');
  } else {
    e.mslSel = prevSel;
    e.aiMslT = 0;
  }
}
function aiCountermeasures(dt) {
  for (const e of [...allies, ...enemies]) {
    if (e.net || e.dead || e.gone || !e.pilot || !e.tune.jet) continue;
    if ((e.flareCd || 0) > 0) continue;
    if ((e.flares || 0) <= 0) continue;
    let threat = null;
    for (const m of activeMissiles) {
      if (!m.alive || m.cosmetic || m.mode !== 'track' || m.team === e.team || m.target !== e) continue;
      const d = m.pos.distanceTo(e.pos);
      if (d < 1450 && (m.m.mclass === 'IR' || d<950) && (!threat || d < threat.d)) threat = { d };
    }
    if (threat && Math.random() < dt * (1.3 + (e.pilot.skill || 0.8) * 1.5)) deployFlares(e);
  }
}

function explodeAt(pos, big) {
  burstSparks(pools, pos, big ? 26 : 8);
  for (let i = 0; i < (big ? 9 : 3); i++) {
    emitSmoke(pools, pos.x + rnd(-4, 4), pos.y + rnd(-2, 4), pos.z + rnd(-4, 4), true,1);
  }
  const distance=camera.position.distanceTo(pos);
  if(distance<230 && game.phase==='fly')game.shake=Math.max(game.shake,(1-distance/230)*(big?.91:.36));
  SFX.boom((big?1:.4)*Math.min(1,440/Math.max(1,distance)));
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
  fr: [0x5c6468, 0x3d464b, 0x8c969a, 0x2d3236],
  cn: [0x697277, 0x3e474c, 0x8a3c36, 0x2b3034],
  se: [0x5c6865, 0x3e4846, 0x8f9a96, 0x2b3231],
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
  if(e.mesh?.userData.baked){
    const wing=e.wingLost<0?1:e.wingLost>0?2:(e.fracture&3)|| (e.pos.x<0?1:2);
    fragments.set(e,e.fracture|wing|(cause==='missile'?4:0));
    burstSparks(pools,e.pos,7);
    return;
  }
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
    : cause === 'missile' ? 'Splashed by a missile from ' + (by || 'the enemy') + '.'
    : 'Shot down by ' + (by || 'the enemy') + '.';
  if (target === player) {
    game.enemyKills++;
    if (game.mode === 'squad') feedAdd('You are down.', 'enemy');
    if (game.mp) {
      mp.lastHitCause = cause || 'shot';
      if (player.streak >= 2) feedAdd('Your ' + player.streak + '-kill run is over.', 'enemy');
    }
    endGame(false, causeText);
    return;
  }
  if (src === player) {
    game.kills++;
    player.streak = (player.streak || 0) + 1;
    player.streakBest = Math.max(player.streakBest || 0, player.streak);
    game.hitKill = true; game.hitKillT = game.time; game.hitMag = 1;
    SFX.hitTick(true, heavy);
    feedAdd(target.label + (cause === 'pilot' ? ' \u2014 pilot killed.' : cause === 'wing' ? ' \u2014 wing torn off.' : ' is down.'), 'ally');
    if (game.mp) showStreak(player.streak, target.label);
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
  const missile = gun.kind === 'missile';
  const heavy = gun.kind === 'heavy' || gun.kind === 'cannon' || missile;
  const dmg = gun.dmg;
  const srcTeam = src ? src.team : (target.team === 'enemy' ? 'ally' : 'enemy');
  if (game.traceHits) {
    game.traceHits.push([target.team === 'enemy' ? 'enemy' : 'ally', +game.time.toFixed(3), gun.id,
      src === player ? game.rounds : -1, pos.toArray().map((v) => +v.toFixed(1))]);
  }
  burstSparks(pools, pos, missile ? 20 : heavy ? (gun.kind === 'heavy' ? 12 : 7) : 3);
  if (missile || Math.random() < (heavy ? 0.42 : 0.14)) emitSmoke(pools, pos.x, pos.y, pos.z, false);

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
  cc.hp = Math.max(0,cc.hp-dmg*(missile?.63:heavy?1.12:1));
  if (compId === 'fuel' && compFrac(target, 'fuel') < 0.45 && Math.random() < 0.4) target.fire = true;
  if (compId === 'engine' && compFrac(target, 'engine') <= 0.001) target.fire = true;
  if (compId === 'wingL' && cc.hp <= 0) target.wingLost = -1;
  if (compId === 'wingR' && cc.hp <= 0) target.wingLost = 1;
  applyComponentState(target, false);

  const cause = missile ? 'missile' : 'shot';
  if (target.hull <= 0) { killPlane(target, src, gun, heavy, cause); return; }
  if (compFrac(target, 'pilot') <= 0.001) { killPlane(target, src, gun, heavy, 'pilot'); return; }
  const wl = target.comp.wingL.hp <= 0 ? -1 : target.comp.wingR.hp <= 0 ? 1 : 0;
  if (wl) { target.wingLost = wl; killPlane(target, src, gun, heavy, 'wing'); }
}

function terrainHit(p) {
  if (p.pos.y > 1050) return false;
  for (const c of world.colliders) {
    if (Math.abs(p.pos.x - c.x) < c.hx &&
        Math.abs(p.pos.z - c.z) < c.hz &&
        p.pos.y < (c.heightAt ? c.heightAt(p.pos.x-c.x,p.pos.z-c.z) : c.top) + 3) return true;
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
  if (sea){
    p.pos.y = 2;
    for(let i=0;i<19;i++)emitSmoke(pools,p.pos.x,2,p.pos.z,true,2);
  }
  for (let i = 0; i < 3; i++) emitSmoke(pools, p.pos.x + rnd(-5, 5), y + rnd(0, 5), p.pos.z + rnd(-5, 5), true);
  p.wreck = null;
}

// Unforced loss: sea, cliffs or the barrage balloon.
function crashPlane(e, how) {
  if (e.dead) return;
  if (e === player) {
    e.dead = true; e.fire = true; e.deathCause = 'crash';
    if (game.mp) {
      if (!(performance.now()-mp.lastHitBy?.at<6000)) mp.lastHitBy = null;
      mp.lastHitCause = 'crash';
    }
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
  // modern ordnance, countermeasures and sensors come back full each sortie
  e.burn = false; e.abFrac = 0; e._abWas = false;
  e.track = 0;
  if (e===player) {
    salvo.length = 0;
    contributors.clear(); lifeId++;
    e.arhIndex = e.tune.missiles.findIndex(m=>m.mclass==='ARH');
    for (const foe of enemies) foe.track = 0;
    e.reloadAt = 0; game.nextDial=0; game.lastSignal=0;game.helmetMix=0;
    salvoButton.hidden = true;
  }
  e.aiStart=rnd(1.8,game.mode==='squad'?6:3.5);
  e.jamT=e.jamCD=0; e.pods=2; e.illuminating='';
  e.mslAmmo = e.tune.missiles.map((m) => m.count); e.mslSel = Math.max(0,e.tune.missiles.findIndex(m=>m.id==='arh')); e.mslCd = 0;
  e.flares = e.tune.flares || 0; e.flareMax = e.tune.flareMax || 0; e.flareCd = 0;
  e.radarLock = { tgt: null, prog: 0 };
  e.irLock = { tgt: null, prog: 0, mslId: '' };
  e.lockTgt = null; e.lockProg = 0; e.lockKind = '';
  e._lockSndProg = 0; e._lockBeep = 0;
  e.aiTarget = null; e.aiMslId = ''; e.aiMslT = 0; e.aiMslCd = 0;
  if (e.mesh && e.mesh.userData.ab) e.mesh.userData.ab.visible = false;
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
    // Favour targets under the sight, even with another pilot behind us.
    let score = d - 1700 * front - 1250 * Math.pow(front, 10);
    if (!force && e === game.hudTarget) score -= 360;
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
    const f = (ownSpec.jet?6150+row*850:1340) + ((i * 37) % 3) * 170 + rnd(-70, 70);
    const r = (col - 1.5) * (ownSpec.jet?1080:340) + rnd(-70, 70);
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
  gate.visible = false; nextSupply = nextSweep = 0;
  camera.clearViewOffset();
  const ownSpec = PLANES[game.selected], foeSpec = PLANES[game.enemy];
  if (!player.mesh || player.spec.id !== ownSpec.id) setEntityMesh(player, ownSpec);
  player.tune = tuneFor(ownSpec); player.team = 'ally'; player.label = 'You';
  if (!player.cockpit || player.cockpitSpec !== ownSpec.id) {
    setCockpit(ownSpec, player.tune);
    player.cockpitSpec = ownSpec.id;
  }
  game.mp = !!mp.joined;
  mpRoundClear();
  clearOrdnance();
  applyWorldForRoom(game.mp ? mp.roomId : '');
  document.body.classList.toggle('jet', !!player.tune.jet);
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
    game.shieldUntil = performance.now() + 2000;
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
      if (ownSpec.jet) {
        sp.pos.set(rnd(-1600,1600),rnd(1200,2300),-10100);
        sp.dir.subVectors(player.pos,sp.pos).normalize();sp.speed=195;sp.label='RADAR INTERCEPT';
      }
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

  fragments.clear();
  weather.set(weather.choose(game.mp?mp.roomId:'',mp.heat,world.mapId));
  game.time = 0; game.launches = 0; game.rounds = 0; game.hits = 0; game.taken = 0; game.dmgTaken = 0;
  player.streak = 0; player.streakBest = 0; game.scoreRefT = -9;
  mp.lastHitBy = null; mp.lastHitCause = '';
  game.kills = game.mp ? mp.roomKills || 0 : 0; game.allyKills = 0; game.enemyKills = 0; game.feed = []; game.focus = null; game.hudTarget = null;
  _feedHtml = null;
  game.hitT = -9; game.hitKillT = -9; game.hitMag = 0; game.hitKill = false; game.hitHeavy = false;
  game.shake = 0; game.vig = 0; game.kick = 0; game.win = false; game.why = '';
  game.endShown = false; game.endAt = 0; game.deathT = 0; game.deathAngle = Math.random() * TAU;
  game.snapCam = true; game.lastStall = -9; game.lastTick = -9; game.lastTakenSfx = -9; game.lastWarn = -9; game.lastHotSfx = -9;
  game.botShots = 0; game.paused = false; game.lastWarnText = '';
  game.targetHold = 0; game.mslEvent = ''; game.mslEventT = -9; game.threat = 0; game.rwrT = 0;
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
  if (game.mp && !game.touch) feedAdd('FIRST TO 15 · Kill +3 · Assist +1 · Bounty +5','info');
  if (game.mp) feedAdd(game.touch ? 'FIRST TO 15 · KILL +3 · ASSIST +1 · ★ +5' : 'ROOM ' + mp.roomId + ' \u00b7 ' + (world.mapName || 'THE CHANNEL') + ' \u2014 ' + (mp.peers.size + 1) + ' pilots in the fight. Good hunting.', 'info');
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
  SFX.ensure(); // Unlock on the gesture, before any asynchronous room join.
  if (game.phase === 'fly') return;
  if (mp.joined && mp.peers.size > MP_MAX_PEERS) { updMpUI(); return; }
  const code = normRoomCode(el.room.value);
  if (code && (!mp.joined || mp.roomId !== code)) {
    mpPendingStart = true;
    setText(el.startbtn, 'JOINING ROOM ' + code + '…');
    mpJoinRoom(code);
    return;
  }
  mpPendingStart = false;
  setText(el.startbtn, 'TAKE OFF');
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
  gate.visible = false; nextSupply = nextSweep = 0;
  SFX.idle();
  fragments.clear();
  game.phase = 'brief'; game.paused = false; game.endShown = false;
  game.mp = false; mpPendingStart = false; game.mpRespawnAt = 0;
  mpRoundClear();
  clearOrdnance();
  applyWorldForRoom(mp.joined ? mp.roomId : '');
  if (el.startbtn) setText(el.startbtn, '[ ENTER ]\u00a0 TAKE OFF');
  const rs0 = $('respawn'); if (rs0) rs0.classList.add('hidden');
  game.showScore = false;
  const sc0 = $('score'); if (sc0) sc0.classList.add('hidden');
  const stk0 = $('streak'); if (stk0) stk0.classList.add('hidden');
  $('hud').classList.add('hidden');
  $('endsheet').classList.add('hidden');
  $('paused').classList.add('hidden');
  $('briefing').classList.remove('hidden');
  document.body.classList.remove('locked', 'cockpit-view', 'flying', 'gyro-on');
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch {} }
  clearPools(); recenterAim(); mouse.fire = false; mouse.zoom = false; zoomSm = 1;
  touchFire = 0; touchBurn = false; gy.on = false; gy.baseSet = false;
  for (const k in keys) keys[k] = false;

  setEntityMesh(player, PLANES[game.selected]);
  document.body.classList.toggle("jet", !!player.spec.jet);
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
    const bounty = player.streak >= 3;
    player.streak = 0;
    // room skirmish: report the loss (with the attacker's id for kill credit)
    // and schedule a fresh airframe after the death cam
    game.mpRespawnAt = endNow + 4600;
    const by = mp.lastHitBy?.id || null;
    const helpers = [];
    for (const [id,c] of contributors) {
      if (by && id!==by && endNow-c.at<12000 && c.damage>=player.hullMax*.08) helpers.push(id);
    }
    game.loss = {by,parts:player.fracture,cause:mp.lastHitCause || 'shot',helpers,bounty,round:mp.heat,life:lifeId};
    mp.sendEv({k:'down', ...game.loss});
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
  $('st-rounds').textContent = String(game.rounds + game.launches);
  $('st-hits').textContent = String(game.hits);
  const fired = game.rounds + game.launches;
  $('st-acc').textContent = fired > 0 ? Math.round((game.hits / fired) * 100) + '%' : '\u2014';
  $('st-taken').textContent = String(game.taken);
  $('endsheet').classList.remove('hidden');
}

/* ============================================================== player input */
const _in = { x: 0, y: 0, roll: 0, thr: 0.8, fire: false, burn: false, aimPt: null, aimDist: 650 };
const _aimWorld = new THREE.Vector3(), _aimRay = new THREE.Vector3(), _aimRight = new THREE.Vector3(), _aimUp = new THREE.Vector3();
const _aimFwd = new THREE.Vector3(), _aimEye = new THREE.Vector3();
const _aimRel = new THREE.Vector3(), _aimLead = new THREE.Vector3(), _yUp = new THREE.Vector3(0, 1, 0);
const turnDir = new THREE.Vector3();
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
  _in.burn = !!(keys.KeyB || touchBurn) && compFrac(player,'engine')>.25;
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
  // Turn assist gets an off-screen bandit back into view. Release the
  // instructor inside the sight cone so the pilot still has to aim.
  _in.aimDir = null;
  game.turning = game.returning = false;
  const r = Math.hypot(player.pos.x,player.pos.z+4200);
  const home = game.mp && r>9600 && (r>12000 || !ht || player.pos.distanceToSquared(ht.pos)>3000*3000);
  if (home || (keys.KeyT && ht && player.tune.jet)) {
    if (home) turnDir.set(0,1450,-4200);
    else turnDir.copy(ht.pos);
    turnDir.sub(player.pos).normalize();
    const along = player.viewFwd.dot(turnDir);
    if (along < (home ? .85 : .97)) {
      if (along < -.88) {
        // Pick a horizontal break instead of pulling a vertical loop.
        const sign = player.viewFwd.x*turnDir.z-player.viewFwd.z*turnDir.x<0?-1:1;
        turnDir.set(-player.viewFwd.z*sign, .08, player.viewFwd.x*sign);
      }
      if (player.pos.y<600) turnDir.y=Math.max(.22,turnDir.y);
      _in.aimDir = turnDir;
      _in.roll = 0;
      game.turning = true; game.returning = home;
    }
  }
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
    jet: !!player.tune.jet, burn: !!player.burn, abFrac: player.abFrac || 0,
    missiles: (player.tune.missiles || []).map((m, i) => ({
      id: m.id, short: m.short, mclass: m.mclass, ammo: player.mslAmmo[i] || 0, sel: i === player.mslSel,
    })),
    lock: {
      tgt: player.lockTgt ? player.lockTgt.spec.name : '', prog: player.lockProg || 0, kind: player.lockKind || '',
      locked: (player.lockProg || 0) >= 1,
    },
    flares: player.flares || 0, threat: game.threat || 0,
    guns: player.rt.rows.map((r) => ({ label: r.label, ammo: r.ammo, max: r.max })),
  };
}
// Afterburner visual: the hidden flame cones behind the nozzles swell with
// the spooled AB fraction, with a fast flicker.
function syncABVisual(e) {
  const ab = e.mesh && e.mesh.userData && e.mesh.userData.ab;
  if (!ab) return;
  const k = clamp(e.abFrac || 0, 0, 1);
  const on = k > 0.03 && !e.gone && !e.dead && !(e.net && e.inactive);
  if (ab.visible !== on) ab.visible = on;
  if (!on) return;
  const fl = 1 + Math.sin(game.time * 53 + (e.slot || 0) * 1.9) * 0.07;
  if (e.mesh.userData.baked) { ab.scale.z = (0.28 + .85 * k) * fl; return; }
  ab.scale.set(0.72 + 0.34 * k, 0.72 + 0.34 * k, (0.55 + 1.05 * k) * fl);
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
    syncABVisual(e);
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
  if (game.mp) return;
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
  weather.buffet(e,dt);
  stepFlight(e, dec, Te, dt);
  applyDamageEffects(e, dt);
  const g = updateGuns(e, dec.fire, dt);
  if (g.firing) {
    game.botShots += g.shots;
    const d = e.pos.distanceTo(player.pos);
    if (d < 1700) SFX.botGun(d, g.heavy ? 'heavy' : g.cannon ? 'cannon' : 'mg');
  }
  // modern sensors: jets run a radar/IR lock and launch missiles when in envelope
  if (Te.jet && Te.missiles && Te.missiles.length) {
    _tmpA.set(0, 0, -1).applyQuaternion(e.quat);
    _tmpB.subVectors(tgt.pos, e.pos);
    const dist = _tmpB.length() || 1;
    const noseDot = _tmpA.dot(_tmpB) / dist;
    updateAILock(e, dt, tgt, noseDot, dist);
  }
}

// Resupply is local to each pilot. The gate faces the approaching aircraft,
// so a crossing from any heading counts and nobody can camp a shared pickup.
const gate = new THREE.Mesh(new THREE.TorusGeometry(170, 3.2, 6, 80),
  new THREE.MeshBasicMaterial({color:0x60ffef,transparent:true,opacity:.8,depthWrite:false}));
gate.position.set(0,1200,-6400);
gate.visible = false;
scene.add(gate);
const scope = $('radar').getContext('2d');
let nextSupply = 0, nextSweep = 0;
function reserveSupply() {
  const i=player.arhIndex, rt=player.rt;
  const lowGun=!rt.jammed && rt.ammo<rt.total*.14;
  const lowRadar=i>=0 && player.mslAmmo[i]<2;
  const lowIR=player.tune.missiles[0]?.mclass==='IR' && !player.mslAmmo[0];
  const lowDecoys=player.flares<4;
  if (!lowGun && !lowRadar && !lowIR && !lowDecoys) {player.reloadAt=0;return;}
  if (!player.reloadAt) player.reloadAt=game.time+14;
  if (game.time<player.reloadAt) return;
  if (lowGun) {
    for (const b of rt.barrels) b.ammo=Math.min(b.max,b.ammo+Math.ceil(Math.max(b.max*.3,b.g.rpm/30)));
    syncGunRows(rt);
  }
  if (lowRadar) player.mslAmmo[i]++;
  else if (lowIR) player.mslAmmo[0]++;
  if (lowDecoys) player.flares=Math.min(player.flareMax,player.flares+4);
  player.reloadAt=0;
  feedAdd('RESERVES · '+[lowGun?'GUNS':null,lowRadar?'+1 ARH':lowIR?'+1 IR':null,lowDecoys?'+4 DECOYS':null].filter(Boolean).join(' · '),'info');
}
function updateScope() {
  if (!player.tune.jet) return;
  const distance = gate.position.distanceTo(player.pos);
  const spent = player.pods<2 || player.rt.ammo < player.rt.total || player.flares < player.flareMax ||
    player.mslAmmo.some((n,i) => n < player.tune.missiles[i].count);
  gate.visible = game.time >= nextSupply && distance > 150;
  if (gate.visible) gate.lookAt(player.pos);
  if (spent && distance <= 170 && game.time >= nextSupply) {
    nextSupply = game.time + 28;
    for (const b of player.rt.barrels) b.ammo = b.max;
    syncGunRows(player.rt);
    player.flares = player.flareMax; player.pods=2;
    player.mslAmmo = player.tune.missiles.map(m=>m.count);
    feedAdd('Rearmed · guns, missiles and decoys full', 'ally');
    SFX.lock(2);
  }
  if (game.time < nextSweep) return;
  nextSweep = game.time + .05;
  reserveSupply();
  const key=game.touch?'':'J ';
  setText($('scrambleRadar'),player.jamT>0?'ECM '+player.jamT.toFixed(1):key+'JAM'+(player.jamCD?' '+Math.ceil(player.jamCD):''));
  setCls($('scrambleRadar'),'ready',player.jamT>0);
  setText($('swarm'),(game.touch?'':'Z ')+'SWARM '+player.pods);
  setCls($('swarm'),'ready',player.pods>0 && !player.mslCd && enemies.some(e=>e.track>=1 && player.pos.distanceToSquared(e.pos)<4900**2));
  setCls($('visor'),'ready',!!keys.KeyH);
  const ready = salvo.length>=2 && player.mslCd<=0;
  salvoButton.hidden = player.arhIndex<0 || enemies.length<2;
  if (!salvoButton.hidden) {
    setCls(salvoButton,'ready',ready);
    const info = player.mslCd>0 ? player.mslCd.toFixed(1)+'s' :
      player.mslAmmo[player.arhIndex]<2 ? 'LOW' : ready ? '×'+salvo.length : salvo.length+'/2';
    setText(salvoButton,(game.touch?'':'G  ')+'SALVO '+info);
  }
  const ctx = scope, h = player.hdg, c = Math.cos(h), s = Math.sin(h);
  ctx.setTransform(2,0,0,2,150,150); ctx.clearRect(-75,-75,150,150);
  ctx.lineWidth = .8;
  const ring = (x,y,r) => { ctx.beginPath(); ctx.arc(x,y,r,0,TAU); ctx.stroke(); };
  ctx.strokeStyle = '#92d9e6ae';
  ring(0,0,70); ctx.fillStyle = '#031c2aad'; ctx.fill();
  ctx.strokeStyle = '#96d4df66'; ring(0,0,35);
  ctx.beginPath(); ctx.moveTo(-70,0);ctx.lineTo(70,0);ctx.moveTo(0,-70);ctx.lineTo(0,70);
  ctx.moveTo(-31,-62); ctx.lineTo(0,0); ctx.lineTo(31,-62); ctx.stroke();
  const dot = (pos,color,selected,service=false) => {
    const dx = pos.x-player.pos.x, dz = pos.z-player.pos.z;
    const k = 65 / Math.max(10000, Math.hypot(dx,dz));
    const x = (dx*c+dz*s)*k, y = (dz*c-dx*s)*k;
    ctx.fillStyle = ctx.strokeStyle = color;
    if (service) ring(x,y,4);
    else ctx.fillRect(x-2.2,y-2.2,4.4,4.4);
    if (selected) { ctx.strokeStyle='#ffe09e'; ring(x,y,6.5); }
  };
  for (const e of allies) if (planeAlive(e)) dot(e.pos,'#84c7ff');
  for (const e of enemies) if (missileTargetable(e)) dot(e.pos,salvo.length>=2 && salvo.includes(e)?'#5cfff4':e.peer?.streak>=3?'#ffe45c':'#ff705d',e===game.hudTarget);
  for (const m of activeMissiles) if (m.target===player && m.mode==='track') dot(m.pos,'#ffdc57');
  dot(gate.position,game.time>=nextSupply?'#60ffef':'#899baa',false,true);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.moveTo(0,-6);ctx.lineTo(4,4);ctx.lineTo(0,2);ctx.lineTo(-4,4);ctx.fill();
  const cooldown = nextSupply-game.time;
  setText($('supply'), player.reloadAt ? 'RESERVE '+Math.ceil(player.reloadAt-game.time)+' S' : cooldown>0 ? 'REARM IN '+Math.ceil(cooldown)+' S' :
    '○ '+(distance/1000).toFixed(1)+' KM · 1200 M');
}

function updateFly(dt) {
  game.time += dt;
  player.jamT=Math.max(0,player.jamT-dt);
  player.jamCD=Math.max(0,player.jamCD-dt);
  updateScope();
  if ((!keys.KeyH && game.targetHold <= 0) || !missileTargetable(game.hudTarget)) pickHudTarget(false);

  const input = readPlayerInput(dt);
  weather.buffet(player,dt);
  stepFlight(player, input, effTune(player), dt);
  if (player.burn && !player._abWas) {
    SFX.abKick();
    game.kick = Math.min(1, game.kick + 0.22);
  }
  player._abWas = player.burn;
  applyDamageEffects(player, dt);
  updatePlayerLock(dt);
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

  if (!game.mp) aiCountermeasures(dt);
  updateMissiles(dt);
  if (game.phase !== 'fly') { updateFlares(dt); return; }
  updateFlares(dt);
  updateFires(dt);
  if (game.phase !== 'fly') return;
  game.threat = computeThreat();
  receiver(player,enemies,activeMissiles,game,mp,SFX,dt);
  syncVisuals(dt);
  updateTracers(dt, true);
  updateSmokes(pools, dt);
  updateSparks(pools, dt);
  updateDebris(pools, dt);
  damageSmoke(dt);
  SFX.engine(player.thr,player.speed,player.abFrac,player.tune.jet,game.view==='cockpit');
  const audio=$('audioNotice'),sound=SFX.status;
  audio.hidden=sound==='running';
  if(!audio.hidden)setText(audio,sound==='muted'?'SOUND OFF · M TO RESTORE':'TAP OR PRESS A KEY FOR AUDIO');
  if(player.tune.jet){
    const _camRight=_hRight.set(1,0,0).applyQuaternion(camera.quaternion);
    for(const e of enemies){
      if(!missileTargetable(e))continue;
      const d=e.pos.distanceToSquared(player.pos);
      if(d<420*420 && !e.passing && _tmpB.subVectors(player.vel,e.vel).lengthSq()>130**2){
        e.passing=true;game.shake=Math.max(game.shake,.16);
        SFX.flyby(_tmpB.subVectors(e.pos,player.pos).dot(_camRight)>0?.9:-.9,.82);
      }
      if(d>800*800)e.passing=false;
    }
    for(const m of activeMissiles)if(m.team!==player.team && !m.whizz && m.pos.distanceToSquared(player.pos)<340*340){
      m.whizz=true;game.shake=Math.max(game.shake,.26);
      SFX.flyby(_tmpB.subVectors(m.pos,player.pos).dot(_camRight)>0?.8:-.8,1,true);
    }
  }
  if (player.stalled && !player.tune.jet && game.time - game.lastStall > 1.7) {
    game.lastStall = game.time;
    SFX.stall();
  }
  if (game.hitMag > 0) game.hitMag = Math.max(0, game.hitMag - dt * 2.6);
  updateCamera(dt);
  drawVisor(THREE,player,game,camera,enemies,allies,dt);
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
  // Retain pre-impact momentum and body rates. Losing lift on one side
  // adds a roll moment, not an instantaneous downward velocity.
  const side=e.wingLost||((e.fracture&1)?-1:1);
  e.wreck={omega:e.omega.clone().add(_wAxis.set(-.27,side*.18,-side*.83)),side};
  e.smokeT=0;
}
const wreckUp=new THREE.Vector3(),wreckNose=new THREE.Vector3();
function wreckStep(e, dt) {
  e.dyingT+=dt;
  if(!e.wreck)initWreck(e);
  const w=e.wreck;
  for(let remaining=dt;remaining>0;remaining-=1/90){
    const h=Math.min(remaining,1/90);
    const speed=Math.max(1,e.vel.length()),density=1.225*Math.exp(-Math.max(0,e.pos.y)/8500);
    const q=.5*density*speed*speed*e.tune.wingArea/e.tune.mass;
    wreckUp.set(0,1,0).applyQuaternion(e.quat);wreckNose.set(0,0,-1).applyQuaternion(e.quat);
    const cross=wreckUp.dot(e.vel)/speed,forward=wreckNose.dot(e.vel)/speed;
    const lift=clamp(.095-2.4*cross,-.66,.78)*Math.max(0,forward)*.54;
    wreckUp.addScaledVector(e.vel,-cross/speed);
    e.vel.multiplyScalar(Math.exp(-q*(.062+.78*cross*cross+.20*(1-forward*forward))*h/speed));
    e.vel.addScaledVector(wreckUp,lift*q*h);e.vel.y-=9.81*h;
    e.pos.addScaledVector(e.vel,h);
    w.omega.z-=w.side*clamp(q/36,0,3)*h*.87;
    w.omega.x+=cross*Math.min(2,q*.02)*h;
    w.omega.multiplyScalar(Math.exp(-(.18+q*.002)*h));
    const spin=w.omega.length();
    if(spin>1e-5)e.quat.multiply(_wq.setFromAxisAngle(_wAxis.copy(w.omega).divideScalar(spin),spin*h)).normalize();
  }
  if(e.dyingT>1.15 && e.mesh?.userData.baked && !(e.fracture&4)){
    fragments.set(e,e.fracture|4);burstSparks(pools,e.pos,5);
  }
  e.smokeT -= dt;
  if (e.smokeT <= 0) {
    e.smokeT = 0.05;
    emitSmoke(pools, e.pos.x, e.pos.y, e.pos.z, true,1,e.vel);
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
      weather.buffet(e,dt);
  stepFlight(e, dec, Te, dt);
      applyDamageEffects(e, dt);
      if (Te.jet && Te.missiles && Te.missiles.length) {
        _tmpA.set(0, 0, -1).applyQuaternion(e.quat);
        _tmpB.subVectors(tgt.pos, e.pos);
        const dist = _tmpB.length() || 1;
        updateAILock(e, dt, tgt, _tmpA.dot(_tmpB) / dist, dist);
      }
    }
  }
  if (!game.mp) aiCountermeasures(dt);
  updateMissiles(dt);
  updateFlares(dt);
  updateFires(dt);
  for (const e of allPlanes()) {
    if (!e.mesh) continue;
    e.mesh.position.copy(e.pos);
    e.mesh.quaternion.copy(e.quat);
    e.mesh.visible = !e.gone;
    const prop = e.mesh.userData.prop;
    if (prop) prop.rotation.z += dt * (e.dead ? 9 : 72);
    syncABVisual(e);
  }
  if (player.cockpit) player.cockpit.group.visible = false;

  updateTracers(dt, false);
  updateSmokes(pools, dt);
  updateSparks(pools, dt);
  updateDebris(pools, dt);
  damageSmoke(dt);
  SFX.engine(player.dead?.08:player.thr,player.speed,player.dead?0:player.abFrac,player.tune.jet);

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
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  const panel = document.querySelector('.bpanel').offsetWidth;
  const wide = innerWidth - panel > 260;
  const width = wide ? innerWidth-panel : innerWidth;
  const a = -2.69 + Math.sin(game.briefT * .15) * .44;
  const r = Math.max(23, player.spec.length * innerHeight / width * 1.76);
  const t = player.pos;
  camera.position.set(t.x+Math.cos(a)*r,t.y+r*(.36+.045*Math.sin(game.briefT*.25)),t.z+Math.sin(a)*r);
  camera.up.set(0,1,0);
  camera.lookAt(t);
  camera.near = CAM.nearWorld; camera.far = CAM.farWorld; camera.fov = 40;
  camera.setViewOffset(innerWidth,innerHeight,wide?-panel/2:0,0,innerWidth,innerHeight);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  player.mesh.position.copy(player.pos);
  player.mesh.quaternion.copy(player.quat);
  player.mesh.rotateZ(0.12);
  player.mesh.rotateX(0.02);
  const bProp = player.mesh.userData.prop;
  if (bProp) bProp.rotation.z += dt * 15;
  const bAb = player.mesh.userData.ab;
  if (bAb) bAb.visible = false;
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
    if(player.tune.jet&&!reduceMotion){
      const force=clamp((player.gLoad-1)*.0025,-.012,.024),ab=player.abFrac||0;
      _tmpB.set(clamp(-player.rates.roll*.008,-.022,.022),
        -force+.0016*Math.sin(game.time*2.7)+ab*.0009*Math.sin(game.time*78),
        .012*ab+.003*Math.sin(game.time*2.7)).applyQuaternion(player.quat);
      camera.position.add(_tmpB);
    }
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
  const look=keys.KeyH && player.tune.jet && missileTargetable(game.hudTarget);
  game.helmetMix+=(Number(!!look)-game.helmetMix)*(1-Math.exp(-dt*10));
  if(game.helmetMix>.005 && missileTargetable(game.hudTarget)) {
    _qStall.copy(camera.quaternion);
    camera.lookAt(game.hudTarget.pos);
    camera.quaternion.slerp(_qStall,1-game.helmetMix);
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
let mpPendingStart = false, mpCopyT = 0, roomAttempt = 0;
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

// Each pilot owns their points. The most recently finished heat travels in
// telemetry too, so joining late or missing an event cannot stall the room.
const contributors = new Map();
let lifeId = 0;
function resetCup() {
  Object.assign(mp,{roomKills:0, assists:0, pts:0, wins:0, heat:1, winner:'', winnerName:'', bannerUntil:0});
  contributors.clear();
}
resetCup();
function nextHeat(heat,id,name) {
  if (!Number.isSafeInteger(heat) || heat<2 || heat<mp.heat || typeof id!=='string' || !id || id.length>64) return;
  // Concurrent finishes converge on the same winner by pilot ID.
  if (heat === mp.heat) {
    if (mp.winner && id >= mp.winner) return;
    if (mp.winner === mp.selfId) mp.wins--;
  } else {
    mp.heat = heat;
    weather.set(weather.choose(mp.roomId,heat,world.mapId));
    mp.pts = 0;
  }
  mp.winner = id;
  mp.winnerName = String(name||'PILOT').slice(0,12);
  if (id===mp.selfId) mp.wins++;
  mp.bannerUntil = performance.now()+5400;
}
function award(points,heat) {
  if (heat && heat!==mp.heat) return;
  mp.pts += points;
  if (mp.pts>=15) nextHeat(mp.heat+1,mp.selfId,mp.label);
}
function mpNewRec(id, label) {
  return {
    id, label: label || callsignFor(id), specId: 'f22a', ent: null,
    last: null, applied: null, recvAt: 0, lagMin: Infinity, respawnTs: 0, joinedAt: performance.now(),
    prevTs: null, prevRecvAt: 0, jitMin: Infinity, extraMs: null,
    kills: 0, streak: 0, streakBest: 0,
  };
}
function mpBuildState(now) {
  const up = (game.phase === 'fly' || game.phase === 'over') && game.mp;
  if (!up && now-mp.idleSent<450 && mp.idleJet===player.spec.id) return null;
  mp.idleSent=up?-1000:now; mp.idleJet=player.spec.id;
  const st = {
    a: up ? 1 : 0,
    n: mp.label || callsignFor(mp.selfId || 'pilot'),
    i: player.spec.id,
    k: mp.roomKills || 0, life:lifeId, heat:mp.heat, pts:mp.pts, wins:mp.wins, ast:mp.assists,
    ...(mp.winner ? { champion:mp.winner, champName:mp.winnerName } : {}),
    s: game.mp ? (player.streak || 0) : 0,
  };
  if (up) {
    st.parts=player.fracture;
    st.d = (player.dead || player.gone) ? 1 : 0;
    if (st.d && game.loss) Object.assign(st,game.loss);
    st.h = Math.round(clamp(player.hull / player.hullMax, 0, 1) * 1000) / 1000;
    st.p = [Math.round(player.pos.x * 100) / 100, Math.round(player.pos.y * 100) / 100, Math.round(player.pos.z * 100) / 100];
    st.v = [Math.round(player.vel.x * 100) / 100, Math.round(player.vel.y * 100) / 100, Math.round(player.vel.z * 100) / 100];
    const q = player.quat;
    st.q = [Math.round(q.x * 1e4) / 1e4, Math.round(q.y * 1e4) / 1e4, Math.round(q.z * 1e4) / 1e4, Math.round(q.w * 1e4) / 1e4];
    const w = player.omega;
    st.w = [Math.round(w.x * 1000) / 1000, Math.round(w.y * 1000) / 1000, Math.round(w.z * 1000) / 1000];
    st.t = Math.round(player.thr * 100) / 100;
    if (player.tune.jet) {
      st.ecm=player.jamT>0?1:0;
      const r=player.radarLock;
      if(r?.prog>=1 && r.tgt?.peerId)st.paint=r.tgt.peerId;
      st.b = player.burn ? 1 : 0; st.ab = Math.round((player.abFrac || 0) * 100) / 100; }
  }
  return st;
}

/* FFA spawn: everyone enters on a shared circle around the arena heart, facing
 * inward at a slightly different altitude band, so the first merge happens
 * within seconds — a new arrival is always somebody's problem. */
function mpPickSpawn() {
  let cx = 0, cz = -4200;
  // slot from the pilot id hash keeps late joiners spread around the circle
  const seed = String(mp.selfId || Math.random());
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  // Two pilots get opposite approaches. Spread larger groups evenly.
  const pilots = [mp.selfId,...mp.peers.keys()].sort();
  const slot = pilots.length > 1 ? 360 * pilots.indexOf(mp.selfId) / pilots.length : (h >>> 0) % 360;
  const jitter = rnd(-8,8);
  let a = ((slot + jitter) / 360) * TAU;
  const r = player.tune.jet ? (netList.some(missileTargetable)?rnd(3400,4300):rnd(3730,4080)) : rnd(1500,1900);
  let band = pilots.length === 2 ? 1400 : [1250, 1600, 1000, 1800][(h >>> 8) & 3];
  // On respawn aim for the busiest group. Sample the approach ring to
  // avoid spawning between two opponents or directly in front of one.
  const live = netList.filter(missileTargetable);
  if (live.length) {
    let best = -Infinity;
    for (const e of live) {
      const score = live.reduce((s,o)=>s+1/(1+e.pos.distanceToSquared(o.pos)/4000000),0) -
        Math.hypot(e.pos.x,e.pos.z+4200)/18000;
      if (score>best) {
        best=score;
        cx=e.pos.x+e.vel.x*1.7; cz=e.pos.z+e.vel.z*1.7;
        band=clamp(e.pos.y+160,900,3900);
      }
    }
    const k=Math.min(1,4700/Math.max(1,Math.hypot(cx,cz+4200)));
    cx*=k; cz=(cz+4200)*k-4200;
    const start=a;
    best=-Infinity;
    for (let j=0;j<12;j++) {
      const theta=start+j*TAU/12, x=cx+Math.sin(theta)*r,z=cz+Math.cos(theta)*r;
      let score=1900;
      for (const e of live) {
        const dx=x-e.pos.x,dz=z-e.pos.z,d=Math.hypot(dx,dz);
        const head=(dx*e.vel.x+dz*e.vel.z)/Math.max(1,d*e.speed);
        score=Math.min(score,d-500*Math.max(0,head)-320*Math.max(0,-head));
      }
      if(score>best){ a=theta; best=score; }
    }
  }
  const pos = new THREE.Vector3(cx + Math.sin(a) * r, band + rnd(-90, 90), cz + Math.cos(a) * r);
  const dir = new THREE.Vector3(cx - pos.x, rnd(18, 42), cz - pos.z).normalize();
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
  e._mkHull = hf; e._hot = e.peer?.streak>=3;
  g.fillStyle = 'rgba(10,12,16,0.55)';
  g.fillRect(4, 6, 312, 68);
  g.strokeStyle = 'rgba(255,178,126,0.85)'; g.lineWidth = 2;
  g.strokeRect(4, 6, 312, 68);
  g.font = '700 25px Consolas, "Courier New", monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffd9b8';
  g.fillText((e._hot ? '★ +5 · '+e.label : e.label + ' \u00b7 ' + e.spec.name).toUpperCase().slice(0, 19), 14, 27);
  g.fillStyle = 'rgba(233,228,211,0.2)'; g.fillRect(14, 49, 292, 12);
  g.fillStyle = hf > 0.5 ? '#f0a93c' : hf > 0.22 ? '#ff8a4a' : '#e2553f';
  g.fillRect(14, 49, Math.max(2, 292 * hf), 12);
  if (e._mkTex) e._mkTex.needsUpdate = true;
}
function mpMarkerTick(e) {
  const m = e.marker; if (!m) return;
  if (e.dead || e.gone || e.inactive) { if (m.visible) m.visible = false; return; }
  if (e._hot !== (e.peer?.streak>=3) || Math.abs((e.hullFrac || 0) - (e._mkHull == null ? -1 : e._mkHull)) > 0.04) mpMarkerDraw(e);
  const dx = e.pos.x - camera.position.x, dy = e.pos.y - camera.position.y, dz = e.pos.z - camera.position.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 14 || dist > 5200) { if (m.visible) m.visible = false; return; }
  m.visible = true;
  // Offset in the sprite's screen-aligned frame, so the label clears
  // the bracket even in a bank, at long range, or during focus zoom.
  m.position.copy(e.pos);
  const unitsPerPixel = dist * 2 * Math.tan(camera.fov * Math.PI / 360) / innerHeight;
  const w = unitsPerPixel * (game.touch ? 92 : 132);
  m.center.set(.5, (game.view==='cockpit'?-1.2:-.5) - Math.max(4, e.tune.span * .36) / (w * .25));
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
  placeBody(e, _mpV, _mpFwd, clamp(sp, 40, e.tune.jet ? 520 : 260), 0.85);
  e.quat.set(q[0], q[1], q[2], q[3]).normalize();
  e.vel.set(vx, vy, vz); e.speed = sp;
  e.netPos.copy(e.pos); e.netVel.copy(e.vel); e.netQuat.copy(e.quat); e.netOmega.set(0, 0, 0);
  e.netThr = 0.85; e.track = 0; e.netSeen = true; e.inactive = false; e.gone = false; e.dead = false; e.netCreditDone = false;
  e.netBurn = false; e.netAb = 0; e.burn = false; e.abFrac = 0;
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
    if (!ent.dead) mpNetDown(ent, msg.by || null, msg.cause || 'shot',msg);
    ent.hull = 0; ent.hullFrac = 0;
    return;
  }
  if (ent.inactive || ent.dead || !ent.netSeen) mpPlaceRemote(ent, p, q, v);
  fragments.set(ent,(msg.parts|0)&7);
  ent.jamT=msg.ecm?1:0; ent.illuminating=msg.paint||'';
  ent.netBurn = !!msg.b;
  ent.netAb = msg.ab != null ? clamp(+msg.ab || 0, 0, 1) : (msg.b ? 1 : 0);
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

function mpNetDown(ent, byId, cause, loss) {
  if (!ent.net || (loss.life && ent.peer?.last?.life>loss.life)) return;
  if (!ent.dead) {
    ent.dead = true; ent.dyingT = 0; ent.fire = true; ent.deathCause = cause || 'shot';
    ent.wreck = null; ent.splashed = false;
    if (ent.mesh) ent.mesh.visible = true;
    if(loss.parts)fragments.set(ent,loss.parts&7);
    shedParts(ent, ent.deathCause);
    explodeAt(ent.pos, true);
  }
  if (ent.netCreditDone || (loss.life && ent.peer.scoredLife===loss.life)) return;
  if (loss.life) ent.peer.scoredLife=loss.life;
  const mine = byId && byId === mp.selfId;
  if (mine) {
    ent.netCreditDone = true;
    game.kills++;
    mp.roomKills = game.kills;
    award(loss.bounty?5:3,loss.round);
    player.streak = (player.streak || 0) + 1;
    player.streakBest = Math.max(player.streakBest || 0, player.streak);
    game.hitKill = true; game.hitKillT = game.time; game.hitMag = 1;
    if (player.dead) player.streak=0;
    else showStreak(player.streak, ent.label);
    SFX.hitTick(true, true);
    feedAdd((loss.bounty?'BOUNTY +5 · ':'+3 · ') + ent.label + (cause === 'pilot' ? ' \u2014 pilot killed.' : cause === 'wing' ? ' \u2014 wing torn off.' : ' is down.'), 'ally');
    return;
  }
  if (Array.isArray(loss.helpers) && loss.helpers.includes(mp.selfId)) {
    mp.assists++;
    award(1,loss.round);
    feedAdd('ASSIST +1 · '+ent.label,'info');
    SFX.hitTick(false,true);
  }
  const killer = byId && netPeers.get(byId);
  ent.netCreditDone = true;
  if (killer) { feedAdd(ent.label + ' is down \u2014 ' + killer.label + ' scores.', 'ally'); }
  else feedAdd(ent.label + (cause === 'fire' ? ' burns and goes down.' : cause === 'crash' ? ' goes down.' : ' is down.'), 'ally');
}

// Shooter-side hit resolution against a remote aircraft: sparks and the hit
// marker play immediately; the target's machine deducts the damage.
function hitNetRemote(target, pos, gun) {
  if (!target.net || target.dead || target.gone) return;
  const missile = gun.kind === 'missile';
  const heavy = gun.kind === 'heavy' || gun.kind === 'cannon' || missile;
  burstSparks(pools, pos, missile ? 20 : gun.kind === 'heavy' ? 12 : heavy ? 7 : 3);
  if (missile || Math.random() < (heavy ? 0.42 : 0.14)) emitSmoke(pools, pos.x, pos.y, pos.z, false);
  game.hits++;
  game.hitT = game.time; game.hitHeavy = heavy;
  game.hitMag = Math.max(game.hitMag, gun.kind === 'heavy' || missile ? 1 : heavy ? 0.72 : 0.42);
  if (game.time - game.lastTick > 0.055) { game.lastTick = game.time; SFX.hitTick(false, heavy); }
  mp.sendHit(target.peerId, gun.dmg, gun.id, pickComponent(target, pos),missile);
}

// The local airframe has been hit by a remote pilot's round (authoritative
// on this machine): apply hull + component damage and maybe go down.
function mpApplyNetHit(msg, fromId) {
  if (!game.mp || player.dead || game.phase !== 'fly' || performance.now() < game.shieldUntil) return;
  if (!Object.hasOwn(GUNS,msg.g) || !netPeers.has(fromId)) return;
  const gDef = GUNS[msg.g];
  const missileHit = gDef.kind === 'missile';
  const dmg = gDef.dmg * (player.tune.jet && gDef.kind==="cannon" ? .86 : 1);
  const heavy = gDef.kind === 'heavy' || gDef.kind === 'cannon' || missileHit;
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
  cc.hp = Math.max(0, cc.hp - dmg * (missileHit?.63:heavy?1.12:1));
  if (compId === 'fuel' && compFrac(player, 'fuel') < 0.45 && Math.random() < 0.4) player.fire = true;
  if (compId === 'engine' && compFrac(player, 'engine') <= 0.001) player.fire = true;
  if (compId === 'wingL' && cc.hp <= 0) player.wingLost = -1;
  if (compId === 'wingR' && cc.hp <= 0) player.wingLost = 1;
  applyComponentState(player, false);
  const gun = { id: msg.g || gDef.id, name: gDef.name, kind: gDef.kind, dmg, cal: gDef.cal };
  const src = { label: aLabel, team: 'enemy', net: true, peerId: fromId };
  const at = performance.now(), prior = contributors.get(fromId);
  contributors.set(fromId,{at,damage:dmg+(prior && at-prior.at<12000 ? prior.damage : 0)});
  mp.lastHitBy = { id: fromId, label: aLabel, at };
  mp.lastHitCause = missileHit ? 'missile' : 'shot';
  if (player.hull <= 0) { killPlane(player, src, gun, heavy, mp.lastHitCause); return; }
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
  if (Array.isArray(msg.more)) {
    for (const hit of msg.more.slice(0,11)) if (hit && !player.dead) mpApplyNetHit(hit,_peerId);
  }
}
function mpOnEv(peerId, msg) {
  if (!game.mp || game.phase === 'brief') return;
  const rec = netPeers.get(peerId);
  if (!rec) return;
  if (msg.k === 'down') {
    const ent = rec.ent;
    if (ent) mpNetDown(ent, msg.by || null, msg.cause || 'shot',msg);
  } else if (msg.k === 'spawn') {
    if (Number.isFinite(msg.ts)) rec.respawnTs = msg.ts;
    if (validVector(msg.p) && validVector(msg.q,4) && validVector(msg.v) && Number.isFinite(msg.ts)) {
      if (rec.last && (rec.last.ts || 0) >= msg.ts) return;   // a newer packet already moved them
      const ent = rec.ent || mpEnsureEnt(rec);
      if (msg.i && PLANES[msg.i] && ent.spec.id !== msg.i) prepEntity(ent, PLANES[msg.i], 'enemy', rec.label);
      ent.net = true; ent.peerId = rec.id; ent.pilot = null;
      mpPlaceRemote(ent, msg.p, msg.q, msg.v);
    }
  } else if (msg.k === 'msl') {
    // remote pilot's missile: cosmetic local copy with smoke, flame and sound
    const mis = spawnRemoteMissileVisual(msg.m, msg.p, msg.v, msg.tgt === mp.selfId);
    if (mis) {
      mis.owner = peerId; mis.uid = msg.uid;
      mis.target = msg.tgt === mp.selfId ? player : netPeers.get(msg.tgt)?.ent || null;
      const p = mis.pos;
      if (Math.hypot(p.x - player.pos.x, p.y - player.pos.y, p.z - player.pos.z) < 3400) SFX.missile();
    }
  } else if (msg.k === 'flare' && validVector(msg.p)) {
    const velocity = validVector(msg.v) ? msg.v : [0,-5,0];
    const f = spawnFlareAt(...msg.p,...velocity);
    if (f && rec.ent && f.pos.distanceTo(rec.ent.pos) < 300) {
      seduceMissilesByFlares(rec.ent, [f]);
      if (f.pos.distanceTo(player.pos) < 1800) SFX.flare();
    }
  } else if (msg.uid) {
    const m = activeMissiles.find(m => m.remote && m.owner === peerId && m.uid === msg.uid);
    if (!m) return;
    if (msg.k === 'track') m.target = msg.tgt === mp.selfId ? player : netPeers.get(msg.tgt)?.ent || null;
    if (msg.k === 'break' || msg.k === 'end') {
      if (msg.k === 'break' && msg.tgt === mp.selfId) {
        game.mslEvent = 'MISSILE DECOYED'; game.mslEventT = game.time;
      }
      detonateMissile(m, null);
    }
  }
}
function validVector(v, n=3) {
  return Array.isArray(v) && v.length === n && v.every(x=>Number.isFinite(x) && Math.abs(x)<1e6);
}
function mpOnState(id, msg, recvAt) {
  if (!Object.hasOwn(PLANES,msg.i) || !Number.isFinite(msg.ts)) return;
  if (msg.a && (!validVector(msg.p) || !validVector(msg.v) || !validVector(msg.q,4)
      || !validVector(msg.w) || !Number.isFinite(msg.h))) return;
  let rec = netPeers.get(id);
  if (!rec) {
    rec = mpNewRec(id, msg && msg.n);
    netPeers.set(id, rec);
    updMpUI();
  }
  const prev = rec.last;
  if (prev && msg.ts < prev.ts) return;
  if (msg.heat>=mp.heat) nextHeat(msg.heat,msg.champion,msg.champName);
  rec.last = msg; rec.recvAt = recvAt;
  if (msg && msg.n) rec.label = String(msg.n).slice(0, 12);
  if (rec.ent && rec.ent.label!==rec.label) { rec.ent.label=rec.label; mpMarkerDraw(rec.ent); }
  if (msg && msg.i && PLANES[msg.i]) rec.specId = msg.i;

  const hasScore = msg && Number.isFinite(msg.k);
  const firstScore = !prev;
  const oldKills = firstScore ? (hasScore ? msg.k : 0) : rec.kills;
  if (hasScore) {
    if (!firstScore && msg.k > oldKills) announceRemoteKill(rec);
    if (msg.k < oldKills) rec.streak = 0;
    rec.kills = msg.k;
  }
  if (msg && Number.isFinite(msg.s)) rec.streak = Math.max(0, msg.s | 0);
  else if (hasScore && !firstScore && msg.k > oldKills) rec.streak += msg.k - oldKills;
  if (msg && msg.d) rec.streak = 0;
  rec.streakBest = Math.max(rec.streakBest || 0, rec.streak || 0);

  if (!game.mp && (!prev || prev.a !== msg.a || prev.i !== msg.i)) updMpUI();
}
function mpPeerJoin(id) {
  let rec = netPeers.get(id);
  if (!rec) { rec = mpNewRec(id); netPeers.set(id, rec); }
  if (game.mp && game.phase !== 'brief' && netList.length < MP_MAX_PEERS) {
    if (!rec.ent) mpEnsureEnt(rec);
    if (!rec.joinedMsg) { rec.joinedMsg = true; feedAdd(rec.label + ' joined the fight.', 'info'); }
  }
  updMpUI();
}
function mpPeerLeave(id) {
  contributors.delete(id);
  const rec = netPeers.get(id);
  if (rec && rec.ent) {
    const e = rec.ent, i = netList.indexOf(e);
    if (i >= 0) netList.splice(i, 1);
    mpDisposeRemote(e);
    rec.ent = null;
    e.gone = e.inactive = true;
    if (game.hudTarget === e) game.hudTarget = null;
    if (game.focus === e) game.focus = null;
    if (game.mp && game.phase !== 'brief') feedAdd(rec.label + ' left the fight.', 'info');
  }
  netPeers.delete(id);
  updMpUI();
}
function mpRoundClear() {
  clearOrdnance();
  for (const e of netList) mpDisposeRemote(e);
  netList.length = 0;
  for (const rec of netPeers.values()) { rec.ent = null; rec.applied = null; rec.lagMin = Infinity; rec.respawnTs = 0; rec.last = null; rec.recvAt = 0; rec.joinedMsg = false; rec.prevTs = null; rec.prevRecvAt = 0; rec.jitMin = Infinity; rec.extraMs = null; }
  game.hudTarget = null; game.focus = null;
}

// Endless room skirmish: after a short death-cam a downed pilot is back in
// the air at a fresh sector point with a full airframe.
function mpRespawnPlayer() {
  gate.visible = false; nextSupply = nextSweep = 0;
  if (!game.mp || game.phase !== 'over') return;
  game.shieldUntil = performance.now() + 2000;
  const sp = mpPickSpawn();
  clearPools();
  clearOrdnance();
  placeBody(player, sp.pos, sp.dir, 158, 0.85);
  if (player.cockpit) { player.cockpit.markDirty(); player.cockpit.group.visible = false; }
  mp.lastHitBy = null; mp.lastHitCause = '';
  game.time = 0; game.deathT = 0; game.endShown = false; game.endAt = 0; game.mpRespawnAt = 0;
  game.paused = false; game.focus = null; game.hudTarget = null; game.snapCam = true;
  game.targetHold = 0; game.mslEvent = ''; game.mslEventT = -9; game.threat = 0; game.rwrT = 0;
  game.hitKill = false; game.hitMag = 0; game.compAlert = ''; game.compAlertT = -9;
  game.launches = 0; game.rounds = 0; game.hits = 0; game.taken = 0; game.dmgTaken = 0;
  game.hitT = game.hitKillT = game.scoreRefT = -9;
  game.feed = []; game.shake = game.vig = game.kick = 0;
  game.win = false; game.why = '';
  recenterAim(); zoomSm = 1; mouse.fire = false; mouse.zoom = false; touchFire = 0; touchBurn = false; gy.baseSet = false;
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
    e.abFrac = e.dead || e.inactive ? 0 : (e.netAb || 0);
    e.burn = !e.dead && !e.inactive && !!e.netBurn;
    syncABVisual(e);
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
        ? 'ROOM ' + mp.roomId + ' \u00b7 ' + n + ' PILOTS CONNECTED' + (flying > 0 ? ' \u00b7 ' + flying + ' IN THE AIR' : ' \u00b7 READY')
        : 'ROOM ' + mp.roomId + ' \u00b7 ' + n + ' PILOTS CONNECTED \u00b7 ' + flying + ' IN THE AIR';
    } else {
      text = 'ROOM ' + mp.roomId + ' \u00b7 WAITING FOR OTHER PILOTS \u2014 SHARE THE LINK';
    }
    cls = 'on';
  } else if (mp.err) {
    text = 'CONNECTION FAILED · RETRY JOIN OR CLEAR THE CODE FOR SOLO';
    cls = 'err';
  } else {
    text = 'SOLO SORTIE \u00b7 ENTER A ROOM CODE TO FLY AGAINST FRIENDS';
  }
  const connected = mp.joined || mp.connecting;
  document.body.classList.toggle('in-room', connected);
  if (el.mpjoin) setText(el.mpjoin, el.room.value ? 'JOIN' : 'CREATE');
  if (el.startbtn && !mpPendingStart) setText(el.startbtn, mp.joined ? 'TAKE OFF  ·  FREE FOR ALL' : 'TAKE OFF');

  if (mp.joined && mp.peers.size > MP_MAX_PEERS) text = 'ROOM FULL · TRY A DIFFERENT CODE';
  setText(st, text);
  const list = $('roster');
  if (mp.joined) {
    const pilots = [...netPeers.values()].map(r=>[r.label,PLANES[r.specId]?.name,r.last?.a?'AIRBORNE':'HANGAR']);
    pilots.unshift([mp.label+' · YOU', PLANES[game.selected].name,game.mp?'AIRBORNE':'HANGAR']);
    list.replaceChildren(...pilots.map(row=>{
      const line = document.createElement('div');
      for (const value of row) {
        const cell = document.createElement('span'); cell.textContent=value; line.append(cell);
      }
      return line;
    }));
  } else list.replaceChildren();
  setCls(st, 'on', cls === 'on');
  setCls(st, 'err', cls === 'err');
  const copyBtn = el.mpcopy || $('mpcopy');
  if (copyBtn && performance.now() > mpCopyT) setText(copyBtn, 'COPY INVITE LINK');
  const pl = el.pleave || $('pleave');
  if (pl) setCls(pl, 'hidden', !connected);
}
function copyFallback(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {}
}
function mpCopyInvite() {
  let code = normRoomCode(el.room ? el.room.value : '');
  if (!code) {
    code = makeRoomCode(4);
    if (el.room) el.room.value = code;
    syncRoomURL(code);
  }
  if (!mp.joined || mp.roomId !== code) mpJoinRoom(code);
  const url = location.origin + location.pathname + '?room=' + code;
  const done = (ok = true) => {
    if (!ok) { window.prompt('Copy this invite link', url); return; }
    mpCopyT = performance.now() + 1700;
    if (el.mpcopy) setText(el.mpcopy, 'COPIED \u2713');
    setTimeout(updMpUI, 1800);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done, () => { done(copyFallback(url) || false); });
  } else { done(copyFallback(url) || false); }
  updMpUI();
}
async function mpJoinRoom(code) {
  code = normRoomCode(code);
  if (!code) { mpLeaveRoom(); return { ok:false }; }
  if (code !== mp.roomId) resetCup();
  const attempt = ++roomAttempt;
  el.room.value = code;
  syncRoomURL(code);
  const res = await mp.join(code);
  if (attempt !== roomAttempt) return res;
  const takeOff = mpPendingStart && game.phase === 'brief';
  mpPendingStart = false;
  if (game.phase === 'brief') {
    applyWorldForRoom(res.ok ? code : '');
    renderBrief();
  }
  updMpUI();
  if (takeOff && res.ok) startGame();
  return res;
}
function mpLeaveRoom() {
  roomAttempt++;
  mpPendingStart = false;
  mp.leave();
  mpRoundClear();
  for (const rec of netPeers.values()) { if (rec.ent) { mpDisposeRemote(rec.ent); rec.ent = null; } }
  netPeers.clear();
  mp.lastHitBy = null; mp.lastHitCause = '';
  if (el.room) el.room.value = '';
  syncRoomURL('');
  if (game.phase !== 'brief') enterBrief();
  else { applyWorldForRoom(''); renderBrief(); updMpUI(); }
}
function wireMpUI() {
  const room = el.room; if (!room) return;
  room.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); room.blur(); if (!mp.connecting) mpJoinRoom(room.value); }
    else if (e.key === 'Escape') room.blur();
  });
  room.addEventListener('input', () => {
    mpPendingStart = false;
    const c = normRoomCode(room.value);
    if (room.value !== c) room.value = c;
    if ((mp.joined || mp.connecting) && c !== (mp.roomId || mp.connectingCode)) {
      roomAttempt++; mp.leave(); syncRoomURL(''); applyWorldForRoom(''); renderBrief();
    }
    if (!c) { mp.err = ''; syncRoomURL(''); }
    updMpUI();
  });
  room.addEventListener('change', () => {

    const c = normRoomCode(room.value);
    if (!c) { if (mp.joined || mp.connecting) mpLeaveRoom(); else { syncRoomURL(''); updMpUI(); } }
    else if (!mp.joined && !mp.connecting) mpJoinRoom(c);
  });
  room.addEventListener('blur', () => { room.value = normRoomCode(room.value); });
  room.addEventListener('focus', () => mp.warm());
  if (el.mpjoin) el.mpjoin.addEventListener('click', () => {
    let c = normRoomCode(room.value);
    if (!c) { c = makeRoomCode(4); room.value = c; }
    if (el.mpjoin.blur) el.mpjoin.blur();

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
    'tb-thr-up', 'tb-thr-dn', 'tb-msl', 'tb-flr', 'tb-ab', 'tb-tgt', 'bandtac',
    'mpjoin', 'mpcopy', 'pleave', 'mp-status', 'pilots', 'startbtn',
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
  const guns = e.rt.rows.map((r) =>
    `<div class="grow"><span>${r.label}</span><b>${r.ammo}</b></div>`).join('');
  const ms = (e.tune.missiles || []).map((m, i) =>
    `<div class="grow msl" data-msl="${i}"><span>${m.short}</span><b>${m.count}</b></div>`).join('');
  el.gunrows.innerHTML = guns + ms;
  el.mslRows = [...el.gunrows.querySelectorAll('.grow.msl')];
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
  if (game.showScore && (game.scoreRefT || 0) < game.time - 0.5) {
    game.scoreRefT = game.time;
    updateScoreboard();
  }
  setText(el.alt, String(Math.max(0, Math.round(player.pos.y))));
  setText(el.spd, String(Math.round(player.speed * 3.6)));
  setBar(el.thrbar, player.thr);
  setText(el.thrpct, (player.burn ? 'AB ' : '') + Math.round(player.thr * 100) + '%');
  setCls(el.thrpct, 'ab', !!player.burn);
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
  const mslList = player.tune.missiles || [];
  for (let i = 0; i < mslList.length; i++) {
    const node = el.mslRows && el.mslRows[i];
    if (!node) continue;
    const ammo = player.mslAmmo[i] || 0;
    const b = node.__b || (node.__b = node.querySelector('b'));
    if (b) setText(b, String(ammo));
    setCls(node, 'empty', ammo <= 0);
    setCls(node, 'on', i === (player.mslSel || 0));
  }

  // ---- team status + kill feed
  let allyAlive = 1, enemyAlive = 0;
  for (const e of allies) if (!e.dead) allyAlive++;
  for (const e of enemies) if (!e.dead && !e.gone && !e.inactive) enemyAlive++;
  if (game.mp) {
    const pilots = 1 + enemies.filter(e => !e.inactive).length;
    setText(el.teamMode, 'HEAT '+mp.heat+(game.touch?'':' · '+weather.name));
    const banner = $('cup');
    banner.hidden = performance.now()>mp.bannerUntil;
    if (!banner.hidden) setText(banner,(mp.winner===mp.selfId?'YOU WIN':mp.winnerName+' WINS')+'  ·  HEAT '+(mp.heat-1)+'   /   NEW HEAT LIVE');
    setText(el.teamA, 'PILOTS ' + pilots);
    setText(el.teamE, mp.pts+'/15 PTS');
    setCls(el.teamA, 'low', pilots <= 1);
    if (el.pilots) { setText(el.pilots, 'ROOM ' + mp.roomId); setCls(el.pilots, 'hidden', false); }
  } else {
    $('cup').hidden = true;
    setText(el.teamMode, (game.mode === 'squad' ? 'SCRAMBLE' : 'DUEL')+(game.touch?'':' · '+weather.name));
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
        return '<div class="kf ' + f.side + '" style="opacity:' + op.toFixed(2) + '">' + escapeHTML(f.text) + '</div>';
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
    const waiting = enemies.some(e => !e.inactive && e.dead) ? 'HOSTILES RESPAWNING' : 'WAITING FOR PILOTS';
    setText(el.bandwho, game.mp ? waiting : 'SECTOR CLEAR');
    setStyle(el.bandwho, 'color', 'var(--dim)');
    setText(el.bandsub, '');
  } else {
    setText(el.bandwho, (ht.jamT>0?'ECM · ':'')+ht.spec.name.toUpperCase() + ' \u00b7 ' + ht.label.toUpperCase());
    setStyle(el.bandwho, 'color', '');
    const bearing = Math.atan2(toBot.dot(right), toBot.dot(fwd));
    let clock = Math.round(((bearing / TAU) * 12 + 12) % 12);
    if (!clock) clock = 12;
    const range = dist < 1000 ? Math.round(dist) + ' M' : (dist / 1000).toFixed(1) + ' KM';
    setText(el.bandsub, range + ' \u00b7 ' + clock + " O'C " + (toBot.dot(up) > 0 ? 'HIGH' : 'LOW'));
  }

  // ---- modern tactical readout + seeker/radar lock state
  const cl = player.tune.jet ? currentLock(player) : { tgt: null, prog: 0, m: null };
  const lockOn = !!ht && !!cl.tgt && cl.tgt === ht && cl.prog >= 1;
  const lockTrack = !!ht && !!cl.tgt && cl.tgt === ht && cl.prog > 0 && cl.prog < 1;
  if (el.bandtac) {
    let tac = '', cls = '';
    if (player.tune.jet) {
      const m = cl.m;
      const parts = [];
      if (game.threat > 0) { cls = 'warn'; parts.push(game.threatKind+' · '+game.threatClock+" O'CLOCK"); }
      if (m) parts.push(m.short.toUpperCase() + ' ' + (player.mslAmmo[player.mslSel] || 0));
      if (lockOn) parts.push(m && m.mclass === 'IR' ? 'IR LOCK' : 'RADAR LOCK');
      else if (lockTrack) parts.push('TRACK ' + Math.round(cl.prog * 100) + '%');
      else if (ht && m && dist > lockRangeFor(player, ht, m) * 1.1) parts.push('OUT OF RNG');
      parts.push('FLR ' + (player.flares || 0));
      if ((player.abFrac || 0) > 0.05) parts.push('AB ' + Math.round(player.abFrac * 100) + '%');
      tac = parts.join('  \u00b7  ');
      if (game.mslEvent && !['IR LOCK','ARH LOCK','SARH LOCK'].includes(game.mslEvent) && game.time - game.mslEventT < 1.8) {
        tac = game.mslEvent + '  \u00b7  ' + tac;
        if (cls !== 'warn') cls = lockOn ? 'lock' : '';
      }
      if (lockOn && !cls) cls = 'lock';
    }
    setText(el.bandtac, tac);
    setCls(el.bandtac, 'lock', cls === 'lock');
    setCls(el.bandtac, 'warn', cls === 'warn');
  }

  // ---- third-person sight, target bracket, lead pip
  const camDirFwd = ht ? _hCam.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(toBot) > 0 : false;
  const ndc = ht ? _hNdc.copy(ht.pos).project(camera) : _hNdc.set(2, 2, 0);
  const onScreen = !!ht && camDirFwd && Math.abs(ndc.x) < 0.97 && Math.abs(ndc.y) < 0.97 && ndc.z < 1;

  const visor=$('helmetData');
  visor.hidden=!(ht && player.tune.jet && onScreen && (keys.KeyH || dist>2600));
  if(!visor.hidden){
    const closure=Math.round(_tmpB.subVectors(player.vel,ht.vel).dot(toBot)/Math.max(dist,1));
    setText(visor,(keys.KeyH?'HMD  ':'')+(dist/1000).toFixed(1)+' KM  '+(closure>=0?'+':'')+closure+' M/S');
    setStyle(visor,'left',clamp((ndc.x*.5+.5)*W,80,W-80)+'px');
    setStyle(visor,'top',clamp((.5-ndc.y*.5)*H+33,70,H-70)+'px');
  }
  if (ht && dist < 12500 && onScreen) {
    const s = clamp(1500 / Math.max(1, dist), 0.68, 1.4);
    setStyle(el.lock, 'left', ((ndc.x * 0.5 + 0.5) * W) + 'px');
    setStyle(el.lock, 'top', ((-ndc.y * 0.5 + 0.5) * H) + 'px');
    setStyle(el.lock, 'transform', 'translate(-50%,-50%) scale(' + s.toFixed(2) + ')');
    setStyle(el.lock, 'opacity', '0.82');
  } else {
    setStyle(el.lock, 'opacity', '0');
  }
  setCls(el.lock,'marked',salvo.length>=2 && salvo.includes(ht));
  setCls(el.lock, 'tracking', lockTrack && dist < 12500 && onScreen);
  setCls(el.lock, 'locked', lockOn && dist < 12500 && onScreen);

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
        if (front && de < 12500) {
          const p = _hNdc.copy(e.pos).project(camera);
          if (Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.97 && p.z < 1) {
            const s = clamp(1150 / Math.max(1, de), 0.44, 1.2);
            setStyle(node, 'left', ((p.x * 0.5 + 0.5) * W) + 'px');
            setStyle(node, 'top', ((-p.y * 0.5 + 0.5) * H) + 'px');
            setStyle(node, 'transform', 'translate(-50%,-50%) scale(' + s.toFixed(2) + ')');
            setStyle(node, 'opacity', clamp(0.92 - de / 12000, 0.62, 0.88).toFixed(2));
            setCls(node, 'ally', e.team === 'ally');
            setCls(node,'marked',salvo.length>=2 && salvo.includes(e));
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

  damageMap(player,compFrac);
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
  else if (game.threat >= 2) { warn = (game.incoming>1 ? game.incoming+' INBOUND' : game.threatKind) + (game.touch ? ' · FLR' : ' · V DECOYS'); red = true; }
  else if (game.threat === 1) { warn = 'MISSILE'; red = true; }
  else if (rt.overheated) { warn = 'GUNS HOT'; red = true; }
  else if (rt.heat > T.heatWarn) warn = 'GUNS HOT';
  else if (game.turning) warn = game.returning?'RETURN TO ARENA':'TURN ASSIST';
  if (warn !== game.lastWarnText) {
    game.lastWarnText = warn;
    setText(el.warn, warn);
    if (warn === 'PULL UP' || warn === 'STALL') { game.lastWarn = game.time; SFX.warn(warn); }
  } else if ((warn === 'PULL UP' || warn === 'STALL') && game.time - game.lastWarn > (warn==='PULL UP'?.69:.83)) {
    game.lastWarn = game.time; SFX.warn(warn);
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
    if (el['tb-msl']) setText(el['tb-msl'], 'MSL ' + (cl.m ? (player.mslAmmo[player.mslSel] || 0) : '0'));
    if (el['tb-flr']) setText(el['tb-flr'], 'FLR ' + (player.flares || 0));
    if (el['tb-ab']) setCls(el['tb-ab'], 'on', !!player.burn);
    setText(el['t-hint'], on ? 'TILT PHONE TO STEER \u00b7 HOLD SCREEN TO FIRE'
      : (gy.err === 'NO GYRO' ? 'DRAG TO STEER & FIRE \u00b7 GYRO UNAVAILABLE' : 'DRAG TO STEER & FIRE \u00b7 TAP GYRO TO TILT-STEER'));
    setCls(el['t-hint'], 'hidden', !(game.time < 9 && game.time > 0.4));
  }
}

/* ================================================================= briefing */
function specRows(spec) {
  if (spec.jet) {
    return [
      ['MAX SPEED', jetSpeedKmh(spec, true) + ' KM/H (AB)'],
      ['DRY SPEED', jetSpeedKmh(spec, false) + ' KM/H'],
      ['THRUST', (spec.thrustKn || powerHp(spec)).toLocaleString('en-US') + ' KN'],
      ['LOADED', spec.mass.toLocaleString('en-US') + ' KG'],
      ['WING', spec.span.toFixed(2) + ' M'],
    ].map(([k, v]) => `<div class="krow"><span class="k">${k}</span><span class="dots"></span><span class="v">${v}</span></div>`).join('');
  }
  return [
    ['TOP SPEED', Math.round(spec.topSpeed * 3.6) + ' KM/H'],
    ['ENGINE', powerHp(spec).toLocaleString('en-US') + ' HP'],
    ['LOADED', spec.mass.toLocaleString('en-US') + ' KG'],
    ['WING', spec.span.toFixed(2) + ' M'],
  ].map(([k, v]) => `<div class="krow"><span class="k">${k}</span><span class="dots"></span><span class="v">${v}</span></div>`).join('');
}
function gunLines(spec) {
  const guns = spec.guns.map((g) => {
    const d = GUNS[g.gun];
    return `<div class="gline"><span class="gn">${g.count} \u00d7 ${d.name}</span><span class="dots"></span><span class="gv">${g.ammo} RDS</span></div>`;
  }).join('');
  const msl = (spec.missiles || []).map((m) => {
    const d = MISSILES[m.m];
    return `<div class="gline msl"><span class="gn">${m.count} \u00d7 ${d.name}</span><span class="dots"></span><span class="gv">${d.mclass}</span></div>`;
  }).join('');
  return guns + msl + (spec.jet?'<div class="gline msl"><span class="gn">2 × Swarm pod</span><span class="dots"></span><span class="gv">5 EACH</span></div>':'');
}

function renderEnemyLine() {
  const foe = PLANES[game.enemy];
  const load = foe.guns.map((g) => (g.count > 1 ? g.count + ' \u00d7 ' : '') + GUNS[g.gun].name)
    .concat((foe.missiles || []).map((m) => MISSILES[m.m].name));
  $('e-line').textContent = foe.pilot + ' \u00b7 ' + foe.role + ' \u00b7 ' + load.join(' + ');
}

function eraList(nation, era) {
  const list = planesOf(nation, era === 'classic' ? 'classic' : 'modern');
  return list.length ? list : planesOf(nation, 'modern');
}

function renderBrief() {
  const tabs = $('tabs'), cards = $('cards'), sel = $('enemy');
  const era = game.era === 'classic' ? 'classic' : 'modern';
  tabs.innerHTML = NATION_ORDER.map((n) => {
    const has = planesOf(n, era).length > 0;
    return `<button type="button" class="tab${n === game.nation ? ' on' : ''}${has ? '' : ' off'}" data-nation="${n}">${NATIONS[n].tab}</button>`;
  }).join('');
  const eras = $('eras');
  if (eras) {
    eras.innerHTML =
      `<button type="button" class="era${era === 'modern' ? ' on' : ''}" data-era="modern">MODERN</button>` +
      `<button type="button" class="era${era === 'classic' ? ' on' : ''}" data-era="classic">CLASSIC</button>`;
  }
  cards.innerHTML = eraList(game.nation, era).map((p) =>
    `<button type="button" class="card${p.id === game.selected ? ' on' : ''}" data-plane="${p.id}">` +
    `<span class="cname">${p.name}</span><span class="cmeta">${p.role.toUpperCase()} \u00b7 ${p.year}</span></button>`).join('');
  const p = PLANES[game.selected];
  const opName = p.jet ? (NATIONS[p.nation].modernOperator || NATIONS[p.nation].operator) : NATIONS[p.nation].operator;
  $('d-name').textContent = p.full;
  $('d-role').textContent = opName + ' \u00b7 ' + p.year;
  const bop = $('briefop');
  if (bop) bop.innerHTML = p.jet
    ? (mp.joined ? MAP_LIST.find(m=>m.id===mapForRoom(mp.roomId)).name : 'DOVER STRAIT ADIZ') + ' &middot; 14:20 &middot; PRESENT DAY'
    : 'DOVER SECTOR &middot; 05:40 &middot; 6 JUNE 1944';
  $('d-specs').innerHTML = specRows(p);
  $('d-guns').innerHTML = gunLines(p);
  {
    const all = PLANE_ORDER.map((id) => PLANES[id]);
    const grp = (label, arr) => arr.length
      ? `<optgroup label="${label}">` + arr.map((x) =>
        `<option value="${x.id}"${x.id === game.enemy ? ' selected' : ''}>${x.name} \u2014 ${x.pilot}</option>`).join('') + '</optgroup>'
      : '';
    sel.innerHTML =
      grp('MODERN FIGHTERS', all.filter((x) => x.jet && x.id !== game.selected)) +
      grp('CLASSIC AIRFRAMES', all.filter((x) => !x.jet && x.id !== game.selected));
  }
  sel.value = game.enemy;
  renderEnemyLine();
  $('modes').innerHTML =
    `<button type="button" class="mode${game.mode === 'duel' ? ' on' : ''}" data-mode="duel">DUEL <span>1 v 1</span></button>` +
    `<button type="button" class="mode${game.mode === 'squad' ? ' on' : ''}" data-mode="squad">SCRAMBLE <span>4 v 8</span></button>`;
  if (mp.joined) updMpUI();
  $('mode-line').textContent = mp.joined
    ? 'FREE FOR ALL · All other pilots are hostile. Respawn after each loss. Highest kill count leads.'
    : game.mode === 'squad'
      ? 'Lead three wingmen vs eight hostiles \u00b7 blue tracers are friendly.'
      : 'One opposing ace, one on one \u00b7 pick your opening and win.';
}

function refreshBriefScene() {
  setEntityMesh(player, PLANES[game.selected]);
  document.body.classList.toggle("jet", !!player.spec.jet);
  setCockpit(PLANES[game.selected], player.tune);
  player.cockpitSpec = game.selected;
  player.cockpit.group.visible = false;
  player.cockpit.markDirty();
  placeBody(player, _tmpA.set(0, 1400, -3000), FWD, 152, 0.8);
  player.mesh.visible = true;
  document.body.classList.toggle('jet', !!PLANES[game.selected].jet);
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
  game.era = PLANES[id].jet ? 'modern' : 'classic';
  if (game.enemy === id || !!PLANES[game.enemy].jet !== !!PLANES[id].jet) {
    game.enemy = RIVALS[id] || opponentOrder(id)[0];
  }
  refreshBriefScene();
  renderBrief();
}
function setEnemy(id) {
  if (!PLANES[id] || id === game.selected) return;
  game.enemy = id;
  if (game.phase === 'brief') renderBrief();
}
function setEra(era) {
  era = era === 'classic' ? 'classic' : 'modern';
  if (era === game.era) return;
  game.era = era;
  const cur = PLANES[game.selected];
  if (era === 'classic') {
    if (cur.jet) {
      const same = planesOf(game.nation, 'classic');
      if (same.length) game.selected = same[0].id;
      else {
        const n = NATION_ORDER.find((x) => planesOf(x, 'classic').length) || 'us';
        game.nation = n;
        game.selected = planesOf(n, 'classic')[0].id;
      }
    }
  } else if (!cur.jet) {
    const list = planesOf(game.nation, 'modern');
    const next = list[0] || PLANES.f22a;
    game.selected = next.id; game.nation = next.nation;
  }
  const sp = PLANES[game.selected];
  if (game.enemy === game.selected || !!PLANES[game.enemy].jet !== !!sp.jet) {
    game.enemy = RIVALS[game.selected] || opponentOrder(game.selected)[0];
  }
  if (game.phase === 'brief') { refreshBriefScene(); renderBrief(); }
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
  let list = planesOf(n, game.era);
  if (!list.length) { game.era = 'modern'; list = planesOf(n, 'modern'); }
  const first = list[0];
  if (first) selectPlane(first.id);
  if (b.blur) b.blur();
});
if ($('eras')) $('eras').addEventListener('click', (e) => {
  const b = e.target.closest('.era');
  if (!b || game.phase !== 'brief') return;
  setEra(b.dataset.era);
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
  weather.step(world,player,game,dt);
  if(game.phase!=='brief'&&!game.paused)fragments.step(dt);
  worldT += dt; world.clock.value=worldT; jetModels.tick(worldT);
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
function switchDetail(e,pixels) {
  const mesh = e.mesh;
  if (!mesh?.visible || !mesh.userData.farMesh) return;
  const {farMesh,bodyMesh,glassMesh,ab} = mesh.userData;
  const size = pixels*e.spec.length/(farMesh.visible?34:28);
  const far = (!e.fracture || mesh.position.distanceToSquared(camera.position)>size*size*9) && mesh.position.distanceToSquared(camera.position)>size*size;
  if (far===farMesh.visible) return;
  farMesh.visible = far;
  mesh.userData.fittings.visible = bodyMesh.visible = glassMesh.visible = !far;
  for (let j=0;j<ab.children.length;j++) ab.children[j].visible = !far || j%2===1;
}
function renderScene() {
  const pixels = innerHeight*.5*camera.projectionMatrix.elements[5];
  for (const e of enemies) switchDetail(e,pixels);
  for (const e of allies) switchDetail(e,pixels);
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
  THREE, scene, camera, renderer, player, game, pools, fragments, weather, get world() { return world; }, keys, aim, mouse,
  PLANES, PLANE_ORDER, GUNS, MISSILES, NATIONS, AI, SFX, Fl, models, AI_: AI,
  MAP_IDS, MAP_LIST, mapForRoom, setWorldMap, applyWorldForRoom,
  get activeMissiles() { return activeMissiles; }, get activeFlares() { return activeFlares; },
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
  toggleView, selectPlane, setEnemy, setEra, render: renderScene, res: RES,
  fireMissile: () => fireMissile(player), cycleMissile: (d) => cycleMissile(d == null ? 1 : d),
  selectMissile: (i) => selectMissile(i), cycleTarget, flare: () => deployFlares(player),
  setBurn(v) { keys.KeyB = !!v; }, setTouchBurn(v) { touchBurn = !!v; },
  toggleAB() { keys.KeyB = !keys.KeyB; return !!keys.KeyB; },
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
        jet: !!player.tune.jet, burn: !!player.burn, abFrac: r1(player.abFrac || 0, 3),
        mslAmmo: (player.mslAmmo || []).slice(), mslSel: player.mslSel || 0,
        flares: player.flares || 0, lockProg: r1(player.lockProg || 0, 3), lockKind: player.lockKind || '',
        lockTgt: player.lockTgt ? player.lockTgt.label : null,
        rcs: player.tune.rcs || 1,
      },
      mapId: world.mapId || 'channel', mapName: world.mapName || '',
      target: game.hudTarget ? game.hudTarget.label : null,
      missilesActive: activeMissiles.length, flaresActive: activeFlares.length,
      threat: game.threat || 0, mslEvent: game.mslEvent || '',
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

// Swap only the visual. A late download must never reset flight, damage,
// the instructor, weapons, or another pilot's current network state.
jetModels.preload(id => {
  for (const e of [player,...enemyPool,...allyPool,...netList]) {
    if (e.spec.id !== id || !e.mesh || e.mesh.userData.baked) continue;
    const old = e.mesh, mesh = models.build(id);
    mesh.visible = old.visible;
    mesh.position.copy(old.position); mesh.quaternion.copy(old.quaternion);
    disposeMesh(old);
    e.mesh = mesh; fragments.set(e,e.fracture||0,false); e.eye = mesh.userData.eye.slice();
    scene.add(mesh);
  }
});
