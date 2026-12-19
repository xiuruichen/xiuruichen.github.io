/* Iron Skies — aircraft, armament and instructor data.
 * Pure data + parameter derivation (no three.js / DOM) so the flight model can
 * also be driven from a Node harness. Figures follow published period data:
 * loaded weights, wing areas, engine power, top speed, gun fit and ammunition. */

export const NATIONS = {
  us: { id: 'us', tab: 'USA', name: 'UNITED STATES', operator: 'USAAF', modernOperator: 'US AIR FORCE', roundel: 'us' },
  de: { id: 'de', tab: 'GER', name: 'GERMANY', operator: 'LUFTWAFFE', modernOperator: 'LUFTWAFFE', roundel: 'de' },
  uk: { id: 'uk', tab: 'UK', name: 'UNITED KINGDOM', operator: 'ROYAL AIR FORCE', modernOperator: 'ROYAL AIR FORCE', roundel: 'uk' },
  su: { id: 'su', tab: 'RUS', name: 'RUSSIA', operator: 'RED AIR FORCE', modernOperator: 'RUSSIAN AIR FORCE', roundel: 'su' },
  jp: { id: 'jp', tab: 'JPN', name: 'JAPAN', operator: 'IMPERIAL FORCES', modernOperator: 'JAPAN AIR SELF-DEFENSE FORCE', roundel: 'jp' },
  fr: { id: 'fr', tab: 'FRA', name: 'FRANCE', operator: 'ARM\u00c9E DE L\'AIR', modernOperator: 'ARM\u00c9E DE L\'AIR', roundel: 'fr' },
  cn: { id: 'cn', tab: 'CHN', name: 'CHINA', operator: 'PLAAF', modernOperator: 'PLA AIR FORCE', roundel: 'cn' },
  se: { id: 'se', tab: 'SWE', name: 'SWEDEN', operator: 'SWEDISH AIR FORCE', modernOperator: 'SWEDISH AIR FORCE', roundel: 'se' },
  // legacy aliases used by the classic briefing in previous builds
  gb: { id: 'uk', tab: 'UK', name: 'UNITED KINGDOM', operator: 'ROYAL AIR FORCE', roundel: 'uk' },
};
export const NATION_ORDER = ['us', 'de', 'uk', 'su', 'jp', 'fr', 'cn', 'se'];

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

  // --- modern rotary / revolver cannon ------------------------------------
  m61:       { name: '20 mm M61A2 Vulcan', short: '20 mm M61A2',            cal: 20.0, kind: 'cannon', rpm: 4200, muzzle: 1060, range: 1450, dmg: 2.6, spread: 0.0052, heat: 0.0010, kick: 0.035, sound: 'cannon', color: 0xffc45c },
  gsh301:    { name: '30 mm GSh-30-1',     short: '30 mm GSh-30-1',         cal: 30.0, kind: 'cannon', rpm: 1500, muzzle: 880,  range: 1300, dmg: 8.0, spread: 0.0046, heat: 0.0080, kick: 0.24,  sound: 'heavy',  color: 0xff9a3c },
  bk27:      { name: '27 mm Mauser BK-27', short: '27 mm BK-27',            cal: 27.0, kind: 'cannon', rpm: 1700, muzzle: 1025, range: 1400, dmg: 6.2, spread: 0.0044, heat: 0.0052, kick: 0.16,  sound: 'heavy',  color: 0xffa43a },
  giat30:    { name: '30 mm GIAT 30M791',  short: '30 mm GIAT 30',          cal: 30.0, kind: 'cannon', rpm: 1800, muzzle: 1025, range: 1400, dmg: 5.8, spread: 0.0042, heat: 0.0048, kick: 0.15,  sound: 'heavy',  color: 0xffa43a },
};

/* ------------------------------------------------------------- missiles */
// Guide classes: IR = heat-seeking (decoyed by flares), SARH = semi-active
// radar (needs the shooter's radar lock held all the way in), ARH = active
// radar (fire-and-forget, tracks on its own after launch). Ranges are in the
// game's compressed world metres. flare = decoy weight per second at a flare,
// lockCone = seeker / radar gimbal half-angle (rad), speed = m/s, turn = rad/s.
export const MISSILES = {
  swarm: {
    name:'Swarm interceptor', short:'Swarm', cal:0,kind:'missile',mclass:'SWARM',id:'swarm',
    radar:true, fireForget:true, range:4900, lockRange:4900, speed:680, turn:2.5,
    dmg:30, proximity:8, life:10, boost:.42, armTime:.35, color:0xffcf89,
  },
  ir_s: {
    name: 'Short-Range IR', short: 'IR Short', cal: 0, kind: 'missile', mclass: 'IR',
    rpm: 1, muzzle: 430, range: 3200, lockRange: 3200, lockCone: 0.42, lockTime: 0.5,
    speed: 570, turn: 3.8, dmg: 103, spread: 0, heat: 0, kick: 0, sound: 'missile', color: 0xffd08a,
    flare: 1.0, proximity: 9, life: 9, boost: 0.35, armTime: 0.35,
  },
  ir_m: {
    name: 'Medium-Range IR', short: 'IR Med', cal: 0, kind: 'missile', mclass: 'IR',
    rpm: 1, muzzle: 480, range: 4100, lockRange: 4100, lockCone: 0.38, lockTime: 0.65,
    speed: 630, turn: 3.1, dmg: 110, spread: 0, heat: 0, kick: 0, sound: 'missile', color: 0xffc27c,
    flare: 0.85, proximity: 10, life: 10, boost: 0.42, armTime: 0.4,
  },
  sarh: {
    name: 'Semi-Active Radar', short: 'SARH', cal: 0, kind: 'missile', mclass: 'SARH',
    rpm: 1, muzzle: 560, range: 7800, lockRange: 7800, lockCone: 0.7, lockTime: 1.1,
    speed: 800, turn: 1.8, dmg: 132, spread: 0, heat: 0, kick: 0, sound: 'missile', color: 0xc7e4ff,
    flare: 0, proximity: 11, life: 12, boost: 0.52, armTime: 0.45, semi: true,
  },
  arh: {
    name: 'Active Radar', short: 'ARH', cal: 0, kind: 'missile', mclass: 'ARH',
    rpm: 1, muzzle: 600, range: 10500, lockRange: 10500, lockCone: 0.7, lockTime: 1.1,
    speed: 880, turn: 1.6, dmg: 124, spread: 0, heat: 0, kick: 0, sound: 'missile', color: 0xb6d9ff,
    flare: 0.1, proximity: 11, life: 14, boost: 0.58, armTime: 0.5, fireForget: true, radar: true,
  },
};
// Missiles live in the same armament table as guns so shared hit paths
// (hitPlane / gunLines / MP net hits) can resolve any weapon by id.
for (const [id, m] of Object.entries(MISSILES)) GUNS[id] = { ...m, id };
for (const [id, g] of Object.entries(GUNS)) if (!g.id) g.id = id;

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

  /* =================================================== modern fighters ===
   * jet: true switches the flight model to constant dry thrust with an
   * afterburner stage (abMult). topSpeed is the dry clean speed in m/s; CD0
   * and the dry thrust are solved so dry thrust balances drag there. rcs scales
   * how far away radar can lock the airframe. */
  f22a: {
    id: 'f22a', nation: 'us', jet: true, name: 'F-22A', full: 'F-22A Raptor', role: '5th-gen air dominance', year: 2005,
    operator: 'USAF \u00b7 1ST FIGHTER WING', pilot: 'Maj. Vance', engine: '2 \u00d7 F119-PW-100', thrustKn: 312,
    mass: 29000, wingArea: 78.0, span: 13.56, length: 18.92, topSpeed: 238, abMult: 1.74, CD0: 0.020, skill: 0.95,
    clMax: 1.22, clAlpha: 3.9, oswald: 0.82, gLimit: 9.0, gNeg: 3.2, maxBank: 82.0,
    rollRate: 3.65, pitchRate: 1.24, rollWn: 4.3, hull: 420, rcs: 0.34, flares: 30,
    guns: [{ gun: 'm61', count: 1, ammo: 480, x: [0.9], y: 0.1 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'us', plate: 'F-22A   AF 05-4091' },
  },
  f35a: {
    id: 'f35a', nation: 'us', jet: true, name: 'F-35A', full: 'F-35A Lightning II', role: '5th-gen multirole', year: 2016,
    operator: 'USAF \u00b7 388TH FW', pilot: 'Capt. Reyes', engine: '1 \u00d7 F135-PW-100', thrustKn: 191,
    mass: 24500, wingArea: 42.7, span: 10.7, length: 15.7, topSpeed: 214, abMult: 1.66, CD0: 0.024, skill: 0.90,
    clMax: 1.25, clAlpha: 3.9, oswald: 0.80, gLimit: 9.0, gNeg: 3.0, maxBank: 82.0,
    rollRate: 3.30, pitchRate: 1.16, rollWn: 4.0, hull: 380, rcs: 0.30, flares: 26,
    guns: [{ gun: 'm61', count: 1, ammo: 182, x: [0.55], y: 0.12 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'us', plate: 'F-35A   AF 15-5188' },
  },
  fa18e: {
    id: 'fa18e', nation: 'us', jet: true, name: 'F/A-18E', full: 'F/A-18E Super Hornet', role: 'Carrier strike fighter', year: 2001,
    operator: 'US NAVY \u00b7 VFA-14', pilot: 'Lt. Cmdr. Hale', engine: '2 \u00d7 F414-GE-400', thrustKn: 200,
    mass: 23500, wingArea: 46.5, span: 13.68, length: 18.31, topSpeed: 204, abMult: 1.74, CD0: 0.026, skill: 0.86,
    clMax: 1.32, clAlpha: 4.0, oswald: 0.79, gLimit: 7.8, gNeg: 2.8, maxBank: 81.5,
    rollRate: 3.65, pitchRate: 1.17, rollWn: 4.2, hull: 370, rcs: 0.78, flares: 36,
    guns: [{ gun: 'm61', count: 1, ammo: 412, x: [0.35], y: 0.22 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'sarh', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x20262a, panel: 0x0d1012, sight: 'hud', units: 'us', plate: 'F/A-18E   BuNo 166608' },
  },
  eft_de: {
    id: 'eft_de', nation: 'de', jet: true, name: 'Eurofighter', full: 'Eurofighter Typhoon (Luftwaffe)', role: 'Air superiority', year: 2004,
    operator: 'LUFTWAFFE \u00b7 TAKTLW 73', pilot: 'Maj. Brandt', engine: '2 \u00d7 EJ200', thrustKn: 180,
    mass: 19500, wingArea: 51.2, span: 10.95, length: 15.96, topSpeed: 226, abMult: 1.78, CD0: 0.022, skill: 0.91,
    clMax: 1.30, clAlpha: 4.1, oswald: 0.81, gLimit: 9.0, gNeg: 3.2, maxBank: 82.0,
    rollRate: 4.00, pitchRate: 1.32, rollWn: 4.5, hull: 350, rcs: 0.63, flares: 34,
    guns: [{ gun: 'bk27', count: 1, ammo: 150, x: [0.62], y: 0.2 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'de', plate: 'EF-2000   30+71' },
  },
  tornado_ecr: {
    id: 'tornado_ecr', nation: 'de', jet: true, name: 'Tornado ECR', full: 'Panavia Tornado ECR', role: 'SEAD strike fighter', year: 1990,
    operator: 'LUFTWAFFE \u00b7 TAKTLW 51', pilot: 'Hptm. Falk', engine: '2 \u00d7 RB199 Mk 105', thrustKn: 152,
    mass: 22500, wingArea: 26.6, span: 13.91, length: 16.72, topSpeed: 196, abMult: 1.64, CD0: 0.033, skill: 0.80,
    clMax: 1.28, clAlpha: 3.9, oswald: 0.74, gLimit: 7.5, gNeg: 2.6, maxBank: 80.5,
    rollRate: 3.00, pitchRate: 1.00, rollWn: 3.5, hull: 360, rcs: 0.86, flares: 42,
    guns: [{ gun: 'bk27', count: 2, ammo: 360, x: [-0.95, 0.95], y: -0.15 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'sarh', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x20262a, panel: 0x0d1012, sight: 'hud', units: 'de', plate: 'TORNADO ECR   46+33' },
  },
  eft_uk: {
    id: 'eft_uk', nation: 'uk', jet: true, name: 'Typhoon FGR4', full: 'Eurofighter Typhoon FGR4', role: 'Multi-role fighter', year: 2008,
    operator: 'RAF \u00b7 1 (F) SQN', pilot: 'Sqn Ldr. Ashby', engine: '2 \u00d7 EJ200', thrustKn: 180,
    mass: 19700, wingArea: 51.2, span: 10.95, length: 15.96, topSpeed: 225, abMult: 1.78, CD0: 0.022, skill: 0.92,
    clMax: 1.30, clAlpha: 4.1, oswald: 0.81, gLimit: 9.0, gNeg: 3.2, maxBank: 82.0,
    rollRate: 4.00, pitchRate: 1.32, rollWn: 4.5, hull: 350, rcs: 0.63, flares: 34,
    guns: [{ gun: 'bk27', count: 1, ammo: 150, x: [-0.62], y: 0.2 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'uk', plate: 'TYPHOON FGR4   ZK381' },
  },
  f35b: {
    id: 'f35b', nation: 'uk', jet: true, name: 'F-35B', full: 'F-35B Lightning II', role: 'STOVL strike fighter', year: 2018,
    operator: 'RAF \u00b7 617 SQN', pilot: 'Sqn Ldr. Tarrant', engine: '1 \u00d7 F135-PW-600', thrustKn: 191,
    mass: 22000, wingArea: 42.7, span: 10.7, length: 15.7, topSpeed: 200, abMult: 1.62, CD0: 0.028, skill: 0.88,
    clMax: 1.27, clAlpha: 3.9, oswald: 0.78, gLimit: 8.6, gNeg: 2.8, maxBank: 81.5,
    rollRate: 3.05, pitchRate: 1.10, rollWn: 3.9, hull: 360, rcs: 0.32, flares: 26,
    guns: [{ gun: 'm61', count: 1, ammo: 220, x: [0.62], y: 0.24 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'uk', plate: 'F-35B   ZM148' },
  },
  su57: {
    id: 'su57', nation: 'su', jet: true, name: 'Su-57', full: 'Sukhoi Su-57 Felon', role: '5th-gen air dominance', year: 2020,
    operator: 'VKS \u00b7 929TH GLITs', pilot: 'Maj. Volkov', engine: '2 \u00d7 AL-41F1', thrustKn: 294,
    mass: 27000, wingArea: 78.8, span: 14.1, length: 20.1, topSpeed: 231, abMult: 1.80, CD0: 0.023, skill: 0.93,
    clMax: 1.24, clAlpha: 3.9, oswald: 0.82, gLimit: 9.0, gNeg: 3.4, maxBank: 82.5,
    rollRate: 3.55, pitchRate: 1.28, rollWn: 4.2, hull: 410, rcs: 0.44, flares: 32,
    guns: [{ gun: 'gsh301', count: 1, ammo: 150, x: [0.72], y: 0.16 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1c2326, panel: 0x0c1113, sight: 'hud', units: 'su', plate: 'Su-57   052 BLUE' },
  },
  su35s: {
    id: 'su35s', nation: 'su', jet: true, name: 'Su-35S', full: 'Sukhoi Su-35S Flanker-E', role: 'Super-maneuverable fighter', year: 2014,
    operator: 'VKS \u00b7 23RD IAP', pilot: 'Capt. Orlov', engine: '2 \u00d7 AL-41F1S', thrustKn: 284,
    mass: 26500, wingArea: 62.0, span: 15.3, length: 21.9, topSpeed: 233, abMult: 1.79, CD0: 0.028, skill: 0.90,
    clMax: 1.28, clAlpha: 4.0, oswald: 0.80, gLimit: 9.5, gNeg: 3.6, maxBank: 83.0,
    rollRate: 3.40, pitchRate: 1.36, rollWn: 4.0, hull: 400, rcs: 0.88, flares: 38,
    guns: [{ gun: 'gsh301', count: 1, ammo: 150, x: [0.7], y: 0.18 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'sarh', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1c2326, panel: 0x0c1113, sight: 'hud', units: 'su', plate: 'Su-35S   92 RED' },
  },
  f15j: {
    id: 'f15j', nation: 'jp', jet: true, name: 'F-15J', full: 'Mitsubishi F-15J Eagle', role: 'Air superiority', year: 1981,
    operator: 'JASDF \u00b7 201ST SQN', pilot: 'Maj. Sato', engine: '2 \u00d7 F100-IHI-220E', thrustKn: 222,
    mass: 24500, wingArea: 56.5, span: 13.05, length: 19.43, topSpeed: 228, abMult: 1.74, CD0: 0.028, skill: 0.89,
    clMax: 1.28, clAlpha: 3.9, oswald: 0.78, gLimit: 9.0, gNeg: 3.0, maxBank: 82.0,
    rollRate: 3.30, pitchRate: 1.22, rollWn: 4.0, hull: 370, rcs: 0.94, flares: 38,
    guns: [{ gun: 'm61', count: 1, ammo: 940, x: [0.45], y: 0.28 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'sarh', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1e2428, panel: 0x0c1012, sight: 'hud', units: 'jp', plate: 'F-15J   52-8856' },
  },
  f2a: {
    id: 'f2a', nation: 'jp', jet: true, name: 'F-2A', full: 'Mitsubishi F-2A', role: 'Multi-role fighter', year: 2000,
    operator: 'JASDF \u00b7 3RD SQN', pilot: 'Capt. Mori', engine: '1 \u00d7 F110-IHI-129', thrustKn: 131,
    mass: 19000, wingArea: 34.8, span: 11.13, length: 15.52, topSpeed: 204, abMult: 1.70, CD0: 0.028, skill: 0.84,
    clMax: 1.30, clAlpha: 4.0, oswald: 0.80, gLimit: 8.6, gNeg: 2.8, maxBank: 81.5,
    rollRate: 3.45, pitchRate: 1.16, rollWn: 4.0, hull: 330, rcs: 0.82, flares: 36,
    guns: [{ gun: 'm61', count: 1, ammo: 512, x: [0.5], y: 0.25 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1e2428, panel: 0x0c1012, sight: 'hud', units: 'jp', plate: 'F-2A   63-8503' },
  },
  f35a_jp: {
    id: 'f35a_jp', nation: 'jp', jet: true, name: 'F-35A', full: 'F-35A Lightning II (JASDF)', role: '5th-gen multirole', year: 2018,
    operator: 'JASDF \u00b7 302ND SQN', pilot: 'Maj. Tanaka', engine: '1 \u00d7 F135-PW-100', thrustKn: 191,
    mass: 24500, wingArea: 42.7, span: 10.7, length: 15.7, topSpeed: 214, abMult: 1.66, CD0: 0.024, skill: 0.90,
    clMax: 1.25, clAlpha: 3.9, oswald: 0.80, gLimit: 9.0, gNeg: 3.0, maxBank: 82.0,
    rollRate: 3.30, pitchRate: 1.16, rollWn: 4.0, hull: 380, rcs: 0.30, flares: 26,
    guns: [{ gun: 'm61', count: 1, ammo: 182, x: [-0.55], y: 0.12 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'jp', plate: 'F-35A   79-8705' },
  },
  rafale_c: {
    id: 'rafale_c', nation: 'fr', jet: true, name: 'Rafale C', full: 'Dassault Rafale C F3-R', role: 'Omnirole fighter', year: 2006,
    operator: 'ARM\u00c9E DE L\'AIR \u00b7 EC 1/7', pilot: 'Cdt. Laurent', engine: '2 \u00d7 M88-2', thrustKn: 150,
    mass: 18500, wingArea: 73.0, span: 10.9, length: 15.27, topSpeed: 221, abMult: 1.77, CD0: 0.023, skill: 0.92,
    clMax: 1.30, clAlpha: 4.1, oswald: 0.82, gLimit: 9.0, gNeg: 3.2, maxBank: 82.0,
    rollRate: 3.85, pitchRate: 1.30, rollWn: 4.3, hull: 340, rcs: 0.54, flares: 34,
    guns: [{ gun: 'giat30', count: 1, ammo: 125, x: [-0.55], y: 0.22 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1b2226, panel: 0x0c1114, sight: 'hud', units: 'fr', plate: 'RAFALE C   113-HV' },
  },
  j20: {
    id: 'j20', nation: 'cn', jet: true, name: 'J-20', full: 'Chengdu J-20 Mighty Dragon', role: '5th-gen air dominance', year: 2017,
    operator: 'PLAAF \u00b7 9TH BRIGADE', pilot: 'Maj. Wei', engine: '2 \u00d7 WS-10C', thrustKn: 294,
    mass: 29000, wingArea: 78.0, span: 13.0, length: 20.4, topSpeed: 232, abMult: 1.78, CD0: 0.023, skill: 0.91,
    clMax: 1.22, clAlpha: 3.8, oswald: 0.81, gLimit: 8.8, gNeg: 3.2, maxBank: 82.0,
    rollRate: 3.35, pitchRate: 1.20, rollWn: 4.0, hull: 400, rcs: 0.38, flares: 30,
    guns: [{ gun: 'gsh301', count: 1, ammo: 150, x: [0.6], y: 0.18 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 4 }],
    cockpit: { frame: 0x1c2226, panel: 0x0c1013, sight: 'hud', units: 'cn', plate: 'J-20   78232' },
  },
  gripen_e: {
    id: 'gripen_e', nation: 'se', jet: true, name: 'JAS 39E', full: 'Saab JAS 39E Gripen', role: 'Light multirole fighter', year: 2019,
    operator: 'SWEDISH AIR FORCE \u00b7 F 7', pilot: 'Maj. Lindqvist', engine: '1 \u00d7 F414G', thrustKn: 98,
    mass: 14500, wingArea: 31.0, span: 9.6, length: 15.2, topSpeed: 216, abMult: 1.72, CD0: 0.024, skill: 0.89,
    clMax: 1.32, clAlpha: 4.1, oswald: 0.81, gLimit: 9.0, gNeg: 3.2, maxBank: 82.0,
    rollRate: 4.20, pitchRate: 1.35, rollWn: 4.6, hull: 300, rcs: 0.50, flares: 32,
    guns: [{ gun: 'bk27', count: 1, ammo: 120, x: [0.42], y: 0.25 }],
    missiles: [{ m: 'ir_s', count: 2 }, { m: 'ir_m', count: 2 }, { m: 'arh', count: 2 }],
    cockpit: { frame: 0x1c2124, panel: 0x0d1012, sight: 'hud', units: 'se', plate: 'JAS 39E   39-7' },
  },
};

export const CLASSIC_ORDER = ['p51d', 'p47d', 'bf109g6', 'bf109u4', 'fw190a8', 'spitfire', 'tempest', 'yak3', 'yak9t', 'a6m5', 'ki84'];
export const JET_ORDER = ['f22a', 'f35a', 'fa18e', 'eft_de', 'tornado_ecr', 'eft_uk', 'f35b', 'su57', 'su35s', 'f15j', 'f2a', 'f35a_jp', 'rafale_c', 'j20', 'gripen_e'];
for (const id of JET_ORDER) {
  for(const rack of PLANES[id].missiles) rack.count+=rack.m==='arh'?4:rack.m==='ir_s'?2:0;
}
export const PLANE_ORDER = [...JET_ORDER, ...CLASSIC_ORDER];
// planesOf(nation, era): era 'classic' -> propeller fighters, otherwise the
// modern jets of that nation (falling back to classic if it has none).
export const planesOf = (nation, era) => {
  const all = PLANE_ORDER.map((id) => PLANES[id]).filter((p) => p.nation === nation);
  const modern = all.filter((p) => p.jet);
  const classic = all.filter((p) => !p.jet);
  if (era === 'classic') return classic;
  if (era === 'all') return all;
  return modern.length ? modern : classic;
};
export const planesOfEra = planesOf;
export const nationHasEra = (nation, era) => planesOf(nation, era === 'classic' ? 'classic' : 'modern').length > 0;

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
  const isJet = !!spec.jet;
  const CD0 = isJet ? Math.max(0.010, spec.CD0 || 0.024) : Math.max(0.0135, spec.power / (V * qS) - k * CLtop * CLtop);
  // Jet dry thrust balances drag at the quoted dry top speed; the afterburner
  // multiplies that thrust by abMult (and with it the top speed by sqrt(abMult)).
  const dryThrust = isJet ? qS * (CD0 + k * CLtop * CLtop) : 0;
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
  const missiles = (spec.missiles || []).map((m) => {
    const count=m.count;
    const d = MISSILES[m.m];
    return {
      id: m.m, gun: m.m, name: d.name, short: d.short, kind: 'missile', mclass: d.mclass,
      count, ammo: count, range: d.range, lockRange: d.lockRange, lockCone: d.lockCone,
      lockTime: d.lockTime, speed: d.speed, turn: d.turn, dmg: d.dmg, muzzle: d.muzzle,
      flare: d.flare, proximity: d.proximity, life: d.life, boost: d.boost, armTime: d.armTime,
      semi: !!d.semi, fireForget: !!d.fireForget, radar: !!d.radar, color: d.color, cal: 0,
    };
  });
  const power = isJet ? dryThrust * 300 : spec.power;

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
    power, idlePower: 0.10, staticThrust: isJet ? dryThrust : spec.mass * G * 2.25, thrRate: 4,
    jet: isJet, abMult: isJet ? (spec.abMult || 1.7) : 1, dryThrust,
    engine: spec.engine || '', thrustKn: spec.thrustKn || 0,
    rcs: spec.rcs || 1, flares: spec.flares || 0, flareMax: spec.flares || 0, missiles,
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
  const guns = spec.guns.map((g) => {
    const d = GUNS[g.gun];
    return g.count + ' \u00d7 ' + d.name + ' (' + g.ammo + ')';
  });
  const msl = (spec.missiles || []).map((m) => m.count + ' \u00d7 ' + MISSILES[m.m].name);
  return guns.concat(msl).join('   ');
}

export function ammoText(spec) {
  const rounds = spec.guns.reduce((a, g) => a + g.ammo, 0).toLocaleString('en-US') + ' rds';
  const msl = (spec.missiles || []).reduce((a, m) => a + m.count, 0);
  return msl ? rounds + ' \u00b7 ' + msl + ' msl' : rounds;
}

export function powerHp(spec) {
  if (spec.jet) return Math.round((spec.thrustKn || 0));
  return Math.round(spec.power / 745.7);
}

// Dry + afterburner top speed in km/h for briefing cards.
export function jetSpeedKmh(spec, ab) {
  const V = spec.topSpeed * (ab ? Math.sqrt(spec.abMult || 1.7) : 1);
  return Math.round(V * 3.6);
}

// Probe order for the opponent picker: everything except the player's own mount.
export function opponentOrder(ownId) {
  return PLANE_ORDER.filter((id) => id !== ownId);
}
