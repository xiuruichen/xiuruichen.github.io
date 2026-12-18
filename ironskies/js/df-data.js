/* Iron Skies — aircraft, armament and instructor data.
 * Pure data + parameter derivation (no three.js / DOM) so the flight model can
 * also be driven from a Node harness. Figures follow published period data:
 * loaded weights, wing areas, engine power, top speed, gun fit and ammunition. */

export const NATIONS = {
  us: { id: 'us', tab: 'USA', name: 'UNITED STATES', operator: 'USAAF', roundel: 'us' },
  de: { id: 'de', tab: 'GERMANY', name: 'GERMANY', operator: 'LUFTWAFFE', roundel: 'de' },
  uk: { id: 'uk', tab: 'RAF', name: 'UNITED KINGDOM', operator: 'ROYAL AIR FORCE', roundel: 'uk' },
  su: { id: 'su', tab: 'USSR', name: 'SOVIET UNION', operator: 'RED AIR FORCE', roundel: 'su' },
  jp: { id: 'jp', tab: 'JAPAN', name: 'JAPAN', operator: 'IMPERIAL FORCES', roundel: 'jp' },
};
export const NATION_ORDER = ['us', 'de', 'uk', 'su', 'jp'];

/* ---------------------------------------------------------------- guns */
// rpm = cyclic rate per barrel. dmg is expressed against airframe integrity
// points; heat is added per barrel-round fired (1.0 = cook-off).
export const GUNS = {
  // rpm per barrel, muzzle velocity m/s, effective tracer range m, damage per round,
  // heat added per barrel-round fired (1.0 = cook-off), dispersion in radians.
  m2_50:     { name: '.50 M2 Browning',   short: '6 \u00d7 .50 M2',            cal: 12.7, kind: 'mg',     rpm: 750, muzzle: 880, range: 1500, dmg: 0.60, spread: 0.0054, heat: 0.0032, kick: 0.02, sound: 'mg',     color: 0xfff2c0 },
  mg131:     { name: '13 mm MG 131',      short: '2 \u00d7 13 mm MG 131',       cal: 13.0, kind: 'mg',     rpm: 900, muzzle: 710, range: 1250, dmg: 1.10, spread: 0.0064, heat: 0.0025, kick: 0.04, sound: 'mg',     color: 0xffd27a },
  mg151:     { name: '20 mm MG 151/20',   short: '20 mm MG 151/20',         cal: 20.0, kind: 'cannon', rpm: 700, muzzle: 805, range: 1300, dmg: 2.80, spread: 0.0044, heat: 0.0075, kick: 0.13, sound: 'cannon', color: 0xffb04a },
  mk108:     { name: '30 mm MK 108',      short: '30 mm MK 108',            cal: 30.0, kind: 'cannon', rpm: 650, muzzle: 500, range: 1000, dmg: 22.00, spread: 0.0062, heat: 0.0450, kick: 0.50, sound: 'heavy',  color: 0xff9a3c },
  hispano:   { name: '20 mm Hispano Mk II', short: '20 mm Hispano Mk II',   cal: 20.0, kind: 'cannon', rpm: 700, muzzle: 840, range: 1350, dmg: 2.80, spread: 0.0044, heat: 0.0075, kick: 0.13, sound: 'cannon', color: 0xffc45c },
  hispano_v: { name: '20 mm Hispano Mk V',  short: '4 \u00d7 20 mm Hispano Mk V', cal: 20.0, kind: 'cannon', rpm: 720, muzzle: 840, range: 1350, dmg: 2.80, spread: 0.0042, heat: 0.0072, kick: 0.13, sound: 'cannon', color: 0xffc45c },
  shvak:     { name: '20 mm ShVAK',       short: '20 mm ShVAK',             cal: 20.0, kind: 'cannon', rpm: 800, muzzle: 815, range: 1250, dmg: 2.80, spread: 0.0046, heat: 0.0120, kick: 0.12, sound: 'cannon', color: 0xffb347 },
  ubs:       { name: '12.7 mm UBS',       short: '12.7 mm UBS',             cal: 12.7, kind: 'mg',     rpm: 800, muzzle: 830, range: 1350, dmg: 0.95, spread: 0.0058, heat: 0.0025, kick: 0.035, sound: 'mg',    color: 0xffe08a },
  ns37:      { name: '37 mm NS-37',       short: '37 mm NS-37',             cal: 37.0, kind: 'cannon', rpm: 240, muzzle: 880, range: 1400, dmg: 36.00, spread: 0.0042, heat: 0.1150, kick: 0.85, sound: 'heavy', color: 0xffa43a },
  type99:    { name: '20 mm Type 99-2',   short: '20 mm Type 99-2',         cal: 20.0, kind: 'cannon', rpm: 520, muzzle: 750, range: 1150, dmg: 2.70, spread: 0.0050, heat: 0.0085, kick: 0.12, sound: 'cannon', color: 0xffb347 },
  type97:    { name: '7.7 mm Type 97',    short: '7.7 mm Type 97',          cal: 7.7,  kind: 'mg',     rpm: 900, muzzle: 750, range: 1100, dmg: 0.27, spread: 0.0068, heat: 0.0012, kick: 0.015, sound: 'mg',    color: 0xfff3c4 },
  ho5:       { name: '20 mm Ho-5',        short: '20 mm Ho-5',              cal: 20.0, kind: 'cannon', rpm: 850, muzzle: 820, range: 1200, dmg: 2.70, spread: 0.0050, heat: 0.0062, kick: 0.12, sound: 'cannon', color: 0xffb347 },
  ho103:     { name: '12.7 mm Ho-103',    short: '12.7 mm Ho-103',          cal: 12.7, kind: 'mg',     rpm: 900, muzzle: 780, range: 1250, dmg: 0.95, spread: 0.0058, heat: 0.0025, kick: 0.035, sound: 'mg',    color: 0xffe08a },
};

/* ---------------------------------------------------------------- fleet */
// Flight figures are for a loaded fighter at ~1,500 m. x positions of guns are
// metres from the centreline (convergence fitted in the game logic).
export const PLANES = {
  p51d: {
    id: 'p51d', nation: 'us', name: 'P-51D', full: 'P-51D-20-NA Mustang', role: 'Escort fighter', year: 1944,
    operator: 'USAAF · 8TH AIR FORCE', pilot: 'Capt. Hale',
    mass: 4200, wingArea: 21.83, span: 11.28, length: 9.83, power: 1080000, topSpeed: 166, skill: 0.82,
    clMax: 1.32, clAlpha: 4.8, oswald: 0.78, gLimit: 6.2, gNeg: 2.6, maxBank: 81.5,
    rollRate: 3.30, pitchRate: 1.20, rollWn: 3.6, hull: 110,
    guns: [{ gun: 'm2_50', count: 6, ammo: 1880, x: [-2.1, -1.7, -1.35, 1.35, 1.7, 2.1], y: -0.02 }],
    cockpit: { frame: 0x4d583f, panel: 0x151718, sight: 'k14', units: 'us', plate: 'P-51D-20-NA   44-63217' },
  },
  p47d: {
    id: 'p47d', nation: 'us', name: 'P-47D', full: 'P-47D-25 Thunderbolt', role: 'Fighter-bomber', year: 1944,
    operator: 'USAAF · 9TH AIR FORCE', pilot: 'Lt. Corwin',
    mass: 6000, wingArea: 27.87, span: 12.42, length: 11.02, power: 1715000, topSpeed: 158, skill: 0.74,
    clMax: 1.36, clAlpha: 4.6, oswald: 0.77, gLimit: 6.0, gNeg: 2.4, maxBank: 80.5,
    rollRate: 2.75, pitchRate: 1.02, rollWn: 3.1, hull: 168,
    guns: [{ gun: 'm2_50', count: 8, ammo: 3400, x: [-2.95, -2.5, -2.05, -1.6, 1.6, 2.05, 2.5, 2.95], y: -0.03 }],
    cockpit: { frame: 0x505a42, panel: 0x141617, sight: 'k14', units: 'us', plate: 'P-47D-25-RE   42-26729' },
  },
  bf109g6: {
    id: 'bf109g6', nation: 'de', name: 'Bf 109G-6', full: 'Bf 109G-6', role: 'Interceptor', year: 1943,
    operator: 'LUFTWAFFE · JG 26', pilot: 'Oblt. Bock',
    mass: 3150, wingArea: 16.05, span: 9.92, length: 8.94, power: 1085000, topSpeed: 150, skill: 0.82,
    clMax: 1.42, clAlpha: 4.9, oswald: 0.76, gLimit: 6.2, gNeg: 2.6, maxBank: 81.5,
    rollRate: 2.85, pitchRate: 1.22, rollWn: 3.4, hull: 82,
    guns: [
      { gun: 'mg151', count: 1, ammo: 200, x: [0], y: 0.0 },
      { gun: 'mg131', count: 2, ammo: 600, x: [-0.27, 0.27], y: 0.31 },
    ],
    cockpit: { frame: 0x3e4540, panel: 0x161718, sight: 'revi', units: 'de', plate: 'Bf 109G-6   W.Nr. 19742' },
  },
  bf109u4: {
    id: 'bf109u4', nation: 'de', name: 'Bf 109G-6/U4', full: 'Bf 109G-6/U4', role: 'Bomber destroyer', year: 1944,
    operator: 'LUFTWAFFE · JG 3', pilot: 'Lt. Kranz',
    mass: 3260, wingArea: 16.05, span: 9.92, length: 8.94, power: 1070000, topSpeed: 148, skill: 0.75,
    clMax: 1.42, clAlpha: 4.9, oswald: 0.76, gLimit: 6.2, gNeg: 2.6, maxBank: 81.0,
    rollRate: 2.80, pitchRate: 1.18, rollWn: 3.4, hull: 84,
    guns: [
      { gun: 'mk108', count: 1, ammo: 60, x: [0], y: 0.0 },
      { gun: 'mg131', count: 2, ammo: 600, x: [-0.27, 0.27], y: 0.31 },
    ],
    cockpit: { frame: 0x3e4540, panel: 0x161718, sight: 'revi', units: 'de', plate: 'Bf 109G-6/U4   W.Nr. 20715' },
  },
  fw190a8: {
    id: 'fw190a8', nation: 'de', name: 'Fw 190A-8', full: 'Fw 190A-8', role: 'Stormbock fighter', year: 1944,
    operator: 'LUFTWAFFE · JG 1', pilot: 'Hptm. Falke',
    mass: 4400, wingArea: 18.30, span: 10.51, length: 9.00, power: 1300000, topSpeed: 160, skill: 0.86,
    clMax: 1.30, clAlpha: 4.7, oswald: 0.76, gLimit: 6.0, gNeg: 2.5, maxBank: 80.5,
    rollRate: 3.75, pitchRate: 1.10, rollWn: 3.9, hull: 122,
    guns: [
      { gun: 'mg131', count: 2, ammo: 950, x: [-0.26, 0.26], y: 0.37 },
      { gun: 'mg151', count: 2, ammo: 500, x: [-1.55, 1.55], y: 0.0 },
      { gun: 'mg151', count: 2, ammo: 280, x: [-2.35, 2.35], y: 0.0 },
    ],
    cockpit: { frame: 0x424a43, panel: 0x161718, sight: 'revi', units: 'de', plate: 'Fw 190A-8   W.Nr. 171832' },
  },
  spitfire: {
    id: 'spitfire', nation: 'uk', name: 'Spitfire LF IX', full: 'Spitfire LF Mk IXE', role: 'Air superiority', year: 1944,
    operator: 'RAF · 127 WING', pilot: 'Sqn Ldr. Ashby',
    mass: 3300, wingArea: 21.34, span: 9.86, length: 9.12, power: 1280000, topSpeed: 151, skill: 0.84,
    clMax: 1.55, clAlpha: 5.0, oswald: 0.80, gLimit: 6.4, gNeg: 2.8, maxBank: 82.0,
    rollRate: 3.20, pitchRate: 1.22, rollWn: 3.5, hull: 78,
    guns: [
      { gun: 'hispano', count: 2, ammo: 240, x: [-1.42, 1.42], y: 0.02 },
      { gun: 'm2_50', count: 2, ammo: 500, x: [-2.05, 2.05], y: 0.02 },
    ],
    cockpit: { frame: 0x4b5642, panel: 0x151617, sight: 'mk2', units: 'uk', plate: 'SPITFIRE LF Mk IXE   MK392' },
  },
  tempest: {
    id: 'tempest', nation: 'uk', name: 'Tempest V', full: 'Tempest Mk V Series 2', role: 'Low-level fighter', year: 1944,
    operator: 'RAF · 150 WING', pilot: 'Wg Cdr. Tarrant',
    mass: 4810, wingArea: 28.0, span: 12.50, length: 10.26, power: 1625000, topSpeed: 165, skill: 0.80,
    clMax: 1.34, clAlpha: 4.7, oswald: 0.78, gLimit: 6.2, gNeg: 2.5, maxBank: 81.0,
    rollRate: 2.75, pitchRate: 1.08, rollWn: 3.2, hull: 108,
    guns: [{ gun: 'hispano_v', count: 4, ammo: 800, x: [-2.25, -1.62, 1.62, 2.25], y: 0.0 }],
    cockpit: { frame: 0x4a5440, panel: 0x151617, sight: 'mk2', units: 'uk', plate: 'TEMPEST Mk V   EJ600' },
  },
  yak3: {
    id: 'yak3', nation: 'su', name: 'Yak-3', full: 'Yakovlev Yak-3', role: 'Front-line fighter', year: 1944,
    operator: 'VVS · 303RD IAD', pilot: 'Lt. Orlov',
    mass: 2692, wingArea: 17.15, span: 9.20, length: 8.50, power: 960000, topSpeed: 160, skill: 0.82,
    clMax: 1.45, clAlpha: 4.9, oswald: 0.78, gLimit: 6.2, gNeg: 2.8, maxBank: 82.0,
    rollRate: 3.30, pitchRate: 1.25, rollWn: 3.7, hull: 66,
    guns: [
      { gun: 'shvak', count: 1, ammo: 120, x: [0], y: 0.0 },
      { gun: 'ubs', count: 2, ammo: 300, x: [-0.56, 0.56], y: 0.25 },
    ],
    cockpit: { frame: 0x4a5a48, panel: 0x17191a, sight: 'pbp', units: 'su', plate: 'YAK-3   No. 1419' },
  },
  yak9t: {
    id: 'yak9t', nation: 'su', name: 'Yak-9T', full: 'Yakovlev Yak-9T', role: 'Anti-armour fighter', year: 1943,
    operator: 'VVS · 42ND IAP', pilot: 'Lt. Gromov',
    mass: 3025, wingArea: 17.15, span: 9.74, length: 8.66, power: 960000, topSpeed: 150, skill: 0.74,
    clMax: 1.40, clAlpha: 4.9, oswald: 0.78, gLimit: 6.0, gNeg: 2.6, maxBank: 80.5,
    rollRate: 2.95, pitchRate: 1.08, rollWn: 3.4, hull: 80,
    guns: [
      { gun: 'ns37', count: 1, ammo: 32, x: [0], y: 0.0 },
      { gun: 'ubs', count: 1, ammo: 220, x: [-0.30], y: 0.25 },
    ],
    cockpit: { frame: 0x4a5a48, panel: 0x17191a, sight: 'pbp', units: 'su', plate: 'YAK-9T   No. 0128' },
  },
  a6m5: {
    id: 'a6m5', nation: 'jp', name: 'A6M5 Zero', full: 'Mitsubishi A6M5 Model 52', role: 'Carrier fighter', year: 1944,
    operator: 'IJN · 601ST KOKUTAI', pilot: 'Lt. Sato',
    mass: 2733, wingArea: 21.30, span: 11.00, length: 9.12, power: 840000, topSpeed: 140, skill: 0.79,
    clMax: 1.58, clAlpha: 4.9, oswald: 0.80, gLimit: 6.0, gNeg: 2.8, maxBank: 82.0,
    rollRate: 3.40, pitchRate: 1.15, rollWn: 3.8, hull: 52,
    guns: [
      { gun: 'type99', count: 2, ammo: 200, x: [-1.65, 1.65], y: 0.0 },
      { gun: 'type97', count: 2, ammo: 1400, x: [-0.42, 0.42], y: 0.29 },
    ],
    cockpit: { frame: 0x4f5a48, panel: 0x17191a, sight: 'type3', units: 'jp', plate: 'A6M5 52   tail 343-121' },
  },
  ki84: {
    id: 'ki84', nation: 'jp', name: 'Ki-84', full: 'Nakajima Ki-84-Ia Hayate', role: 'Army interceptor', year: 1944,
    operator: 'IJA · 22ND SENTAI', pilot: 'Capt. Mori',
    mass: 3610, wingArea: 21.0, span: 11.24, length: 9.95, power: 1485000, topSpeed: 168, skill: 0.88,
    clMax: 1.48, clAlpha: 4.9, oswald: 0.79, gLimit: 6.2, gNeg: 2.6, maxBank: 81.5,
    rollRate: 3.20, pitchRate: 1.18, rollWn: 3.6, hull: 90,
    guns: [
      { gun: 'ho5', count: 2, ammo: 300, x: [-1.55, 1.55], y: 0.0 },
      { gun: 'ho103', count: 2, ammo: 500, x: [-0.24, 0.24], y: 0.35 },
    ],
    cockpit: { frame: 0x4b5847, panel: 0x17191a, sight: 'type3', units: 'jp', plate: 'Ki-84-Ia   No. 1147' },
  },
};
export const PLANE_ORDER = ['p51d', 'p47d', 'bf109g6', 'bf109u4', 'fw190a8', 'spitfire', 'tempest', 'yak3', 'yak9t', 'a6m5', 'ki84'];
export const planesOf = (nation) => PLANE_ORDER.map((id) => PLANES[id]).filter((p) => p.nation === nation);

/* --------------------------------------------------------- derived tune */
const G = 9.80665;
const RAD = Math.PI / 180;

export function tuneFor(spec) {
  const S = spec.wingArea, b = spec.span, AR = (b * b) / S;
  const CL0 = 0.145, CLalpha = spec.clAlpha;
  const k = 1 / (Math.PI * spec.oswald * AR);
  // Zero-lift drag that lets full throttle settle at the quoted top speed.
  const V = spec.topSpeed;
  const qS = 0.5 * 1.225 * V * V * S;
  const CLtop = (spec.mass * G) / qS;
  const CD0 = Math.max(0.0135, spec.power / (V * qS) - k * CLtop * CLtop);
  // Mouse-aim handling (Enlisted / War Thunder arcade): the wing keeps its
  // lift into a higher protected coefficient before the stall break, giving
  // the slow-speed turn authority and the corner speed a fighter needs.
  const stallCL = spec.clMax * 1.55;
  const alphaStall = ((stallCL - CL0) / CLalpha) * 1.04 + 0.015;
  const mLen = spec.mass / 4200, lLen = spec.length / 9.83, sLen = spec.span / 11.28;

  const guns = spec.guns.map((g) => {
    const d = GUNS[g.gun];
    return {
      id: g.gun, name: d.name, short: d.short, cal: d.cal, kind: d.kind, count: g.count,
      ammo: g.ammo, rpm: d.rpm, interval: 60 / d.rpm, muzzle: d.muzzle, range: d.range,
      dmg: d.dmg, spread: d.spread, heat: d.heat, kick: d.kick, sound: d.sound, color: d.color,
      x: (g.x || [0]).slice(), y: g.y || 0,
    };
  });
  const ammo = spec.guns.reduce((a, g) => a + g.ammo, 0);
  const bankLim = Math.min(82, Math.max(77, Math.acos(1 / spec.gLimit) / RAD + 0.4));

  return {
    id: spec.id, name: spec.name, full: spec.full, role: spec.role, year: spec.year,
    operator: spec.operator, pilot: spec.pilot, nation: spec.nation, spec, topSpeed: spec.topSpeed, vStallRef: Math.sqrt(2 * spec.mass * G / (1.225 * S * Math.max(0.5, stallCL))),
    gravity: G, mass: spec.mass, wingArea: S, span: b, chord: S / b, aspect: AR,
    inertia: {
      pitch: 9500 * mLen * lLen * lLen,
      roll: 4800 * mLen * sLen * sLen,
      yaw: 11000 * mLen * sLen * sLen,
    },
    CL0, CLalpha, alphaStall, stallDrop: 0.42, stallDrag: 0.20, stallBlend: 0.10,
    CD0, oswald: spec.oswald, CYbeta: 0.39,
    Clbeta: -0.040, Clp: -0.34, Clr: 0.10, Clda: 0.155,
    Cm0: 0.016, Cmalpha: -0.68, Cmq: -20, Cmde: 1.05, Cmstall: -0.34,
    Cnbeta: 0.075, Cnp: -0.030, Cnr: -0.14, Cndr: 0.105, Cnda: -0.006,
    defl: { aileron: 0.28, elevator: 0.40, rudder: 0.34 }, actRate: 26,
    power: spec.power, idlePower: 0.10, staticThrust: spec.mass * G * 2.25, thrRate: 4,
    fcs: {
      maxBank: (spec.maxBank || bankLim) * RAD, pitchUpMax: 1.15, pitchDownMax: 1.00,
      gLimit: spec.gLimit * 1.18, gNeg: spec.gNeg * 1.55, clProtect: stallCL, alphaLimit: 1.0,
      // mouse-aim instructor gains: full-deflection nose rates (yaw right, pitch
      // up / down), alpha and sideslip lead limits that keep the sight tracking
      // the pointer, roll loop gains onto the commanded bank, push authority,
      // and the assisted-turn energy low/high speed band in stall speeds
      pursuit: {
        kAim: 10, kPath: 4, kBeta: 1.0, aimAngle: 0.28, viewLag: 1.0,
        kRoll: 5.0, kd: 2.1, rollBrake: 2.6, rollDead: 0.02, bankMax: 2.30,
        nFloor: 0.05, vLo: 1.5, vHi: 2.7,
      },
      roll: { wn: (spec.rollWn || 4.0) * 1.5, zeta: 0.90, rateMax: spec.rollRate * 1.28 },
      pitch: {
        wn: 5.2, zeta: 0.92, rateMax: spec.pitchRate * 1.2, wnGamma: 2.4, gammaRateMax: 0.66,
        gammaRateDown: 0.40, ka: 5.0, alphaRateMax: 0.95,
      },
      yaw: { wn: 3.2, zeta: 0.90, rateMax: 1.0 },
      bankCurve: 1.12,
    },
    guns, ammo, muzzle: Math.max(...guns.map((g) => g.muzzle)),
    hitRadius: Math.min(8.0, Math.max(5.4, b * 0.64)),
    heatWarn: 0.62, cool: 0.085,
    hull: spec.hull, wingspan: b, skill: spec.skill || 0.78,
    cockpit: spec.cockpit,
  };
}

export function armamentText(spec) {
  return spec.guns.map((g) => {
    const d = GUNS[g.gun];
    return g.count + ' \u00d7 ' + d.name + ' (' + g.ammo + ')';
  }).join('   ');
}

export function ammoText(spec) {
  return spec.guns.reduce((a, g) => a + g.ammo, 0).toLocaleString('en-US') + ' rds';
}

export function powerHp(spec) {
  return Math.round(spec.power / 745.7);
}

// Probe order for the opponent picker: everything except the player's own mount.
export function opponentOrder(ownId) {
  return PLANE_ORDER.filter((id) => id !== ownId);
}
