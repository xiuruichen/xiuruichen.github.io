/* Iron Skies — first-person cockpit and period instrument panels.
 * Geometry is modelled around the pilot's eye at the origin of the returned
 * group: nose along -Z, up +Y, right +X. The instrument panel is a live canvas
 * redrawn at ~24 Hz with country-specific dials, units and layout; the 3D pit
 * adds canopy bows, side consoles, throttle quadrant, gunsight body and a
 * reflector reticle. */

import { mergeByMaterial } from './df-batch.js';

export function createCockpit(THREE, spec, T) {
  const cp = spec.cockpit || {};
  const units = cp.units || 'us';
  const metric = ['de', 'su', 'jp', 'fr', 'cn', 'se'].includes(units);
  const sightKind = cp.sight || 'k14';
  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const font = (px, w = 600) => `${w} ${px}px "Bahnschrift","Arial Narrow",Arial,sans-serif`;

  /* ----------------------------------------------------------- themes */
  const THEMES = {
    us: {
      bg: '#21262b', bg2: '#2e343a', seam: '#0c0e10', edge: '#5b636a', rivet: '#3c4349',
      plate: '#15191d', plateEdge: '#828b91', txt: '#ece7d6', dim: '#b8b5a8',
      bezel: '#545c63', bezelHi: '#aab2b8', bezelLo: '#0d1013', face: '#12171b', faceHi: '#2a353e',
      mark: '#f5f1e2', markDim: '#c8c4b5', accent: '#36b07a', red: '#e8563c', amber: '#e6bd40',
      label: 'MANIFOLD', unit2: 'IN HG', rpmMax: 3000, gMax: 12, oilUnit: '\u00b0F',
      oilMin: 100, oilMax: 340, oilStep: 60, oilGreen0: 150, oilGreen1: 260, fuelUnit: 'FUEL',
      pattern: 'wrinkle', accent2: '#e6bd40',
    },
    de: {
      bg: '#5a675e', bg2: '#6b796e', seam: '#222a25', edge: '#8e9c91', rivet: '#39453d',
      plate: '#202621', plateEdge: '#9da89c', txt: '#efebdc', dim: '#c4c6ba',
      bezel: '#3f4a43', bezelHi: '#a3b0a6', bezelLo: '#0b0f0c', face: '#131913', faceHi: '#303a32',
      mark: '#f4f1e3', markDim: '#c6c8bc', accent: '#4dbb78', red: '#e6583c', amber: '#ecbb34',
      label: 'ATA', unit2: 'LADEDRUCK', rpmMax: 2700, gMax: 12, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 120, oilStep: 25, oilGreen0: 60, oilGreen1: 95, fuelUnit: 'KRAFTSTOFF',
      pattern: 'mottle', accent2: '#ecbb34',
    },
    uk: {
      bg: '#1f2326', bg2: '#2c3134', seam: '#080a0b', edge: '#555d60', rivet: '#3a4144',
      plate: '#121618', plateEdge: '#868e92', txt: '#efe9d5', dim: '#b5b2a5',
      bezel: '#4e565a', bezelHi: '#a2abb0', bezelLo: '#0b0d0f', face: '#101416', faceHi: '#262f34',
      mark: '#f6f0dc', markDim: '#c6c1af', accent: '#44b27b', red: '#e64c33', amber: '#e5af3e',
      label: 'BOOST', unit2: 'LB/SQ IN', rpmMax: 3000, gMax: 12, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 120, oilStep: 25, oilGreen0: 55, oilGreen1: 95, fuelUnit: 'FUEL',
      pattern: 'crackle', accent2: '#e5af3e',
    },
    su: {
      bg: '#566458', bg2: '#667569', seam: '#222a25', edge: '#8c9a8e', rivet: '#39443d',
      plate: '#1f2621', plateEdge: '#9ca89c', txt: '#eff0e0', dim: '#c4cabd',
      bezel: '#3d4841', bezelHi: '#a1aea3', bezelLo: '#0c0f0d', face: '#131813', faceHi: '#2e392f',
      mark: '#f3f2e2', markDim: '#c3c9bb', accent: '#77b877', red: '#de543a', amber: '#e6c252',
      label: 'BOOST', unit2: 'MM HG', rpmMax: 2400, gMax: 12, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 120, oilStep: 25, oilGreen0: 55, oilGreen1: 95, fuelUnit: 'FUEL',
      pattern: 'hammer', accent2: '#c44336',
    },
    jp: {
      bg: '#4a574f', bg2: '#59685e', seam: '#1b221e', edge: '#7e8c80', rivet: '#303a34',
      plate: '#1b211e', plateEdge: '#8f9b8f', txt: '#eeeada', dim: '#bdc2b5',
      bezel: '#3a453f', bezelHi: '#9dab9f', bezelLo: '#0a0d0b', face: '#121712', faceHi: '#2c372f',
      mark: '#f4efdd', markDim: '#c0c5b7', accent: '#54ad7a', red: '#de543c', amber: '#e4b84e',
      label: 'MANIFOLD', unit2: 'MM HG', rpmMax: 2600, gMax: 12, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 120, oilStep: 25, oilGreen0: 55, oilGreen1: 95, fuelUnit: 'FUEL',
      pattern: 'mottle', accent2: '#c44336',
    },
    fr: {
      bg: '#20252a', bg2: '#2d343a', seam: '#0b0d0f', edge: '#5a636b', rivet: '#3b4349',
      plate: '#14181c', plateEdge: '#828b92', txt: '#e9e6d8', dim: '#b3b2a8',
      bezel: '#4f585f', bezelHi: '#a7b0b6', bezelLo: '#0c0f12', face: '#11161a', faceHi: '#28333c',
      mark: '#f2efe2', markDim: '#c5c2b5', accent: '#3bb58a', red: '#e8563c', amber: '#e6bd40',
      label: 'PCN', unit2: 'MACH', rpmMax: 3000, gMax: 15, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 140, oilStep: 30, oilGreen0: 60, oilGreen1: 105, fuelUnit: 'CARBURANT',
      pattern: 'hammer', accent2: '#e6bd40',
    },
    cn: {
      bg: '#24282b', bg2: '#30363a', seam: '#0c0e10', edge: '#5e666b', rivet: '#3e464b',
      plate: '#16191c', plateEdge: '#858c91', txt: '#ece7d6', dim: '#b8b5a8',
      bezel: '#525a60', bezelHi: '#aab2b8', bezelLo: '#0d1013', face: '#12161a', faceHi: '#2a333a',
      mark: '#f5f1e2', markDim: '#c8c4b5', accent: '#e0a83a', red: '#e8563c', amber: '#e6bd40',
      label: 'HUD', unit2: 'MACH', rpmMax: 3000, gMax: 15, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 140, oilStep: 30, oilGreen0: 60, oilGreen1: 105, fuelUnit: 'FUEL',
      pattern: 'hammer', accent2: '#e0a83a',
    },
    se: {
      bg: '#20262b', bg2: '#2d353b', seam: '#0b0d0f', edge: '#5a636b', rivet: '#3b4349',
      plate: '#14181c', plateEdge: '#828b92', txt: '#e9e6d8', dim: '#b3b2a8',
      bezel: '#4f585f', bezelHi: '#a7b0b6', bezelLo: '#0c0f12', face: '#11161a', faceHi: '#28333c',
      mark: '#f2efe2', markDim: '#c5c2b5', accent: '#4aa8d8', red: '#e8563c', amber: '#e6bd40',
      label: 'HUD', unit2: 'MACH', rpmMax: 3000, gMax: 15, oilUnit: '\u00b0C',
      oilMin: 20, oilMax: 140, oilStep: 30, oilGreen0: 60, oilGreen1: 105, fuelUnit: 'FUEL',
      pattern: 'wrinkle', accent2: '#4aa8d8',
    },
  };
  const th = THEMES[units] || THEMES.us;

  /* ----------------------------------------------------------- canvas */
  const CW = 1024, CH = 332;
  const canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  let ctx = canvas.getContext('2d');
  let x = ctx; // drawing helpers address the live panel context as `x`
  // run fn with both drawing contexts redirected to c (used to paint the static
  // instrument artwork into the cached panel background)
  function withCtx(c, fn) { const pc = ctx, px = x; ctx = c; x = c; try { fn(); } finally { ctx = pc; x = px; } }
  const panelTex = new THREE.CanvasTexture(canvas);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  panelTex.anisotropy = 8;
  panelTex.generateMipmaps = true;
  panelTex.minFilter = THREE.LinearMipmapLinearFilter;

  // deterministic noise for the static panel finish
  const rng = (seed) => {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  };

  function makePanelBg() {
    const c = document.createElement('canvas');
    c.width = CW; c.height = CH;
    const x = c.getContext('2d');
    const r = rng(1944 + units.charCodeAt(0));
    const g = x.createLinearGradient(0, 0, 0, CH);
    g.addColorStop(0, th.bg2); g.addColorStop(0.45, th.bg); g.addColorStop(1, th.bg2);
    x.fillStyle = g; x.fillRect(0, 0, CW, CH);
    // finish texture
    if (th.pattern === 'wrinkle') {
      x.globalAlpha = 0.16;
      for (let i = 0; i < 520; i++) {
        const yy = r() * CH, xx = r() * CW, ww = 4 + r() * 16;
        x.strokeStyle = r() > 0.5 ? '#000' : '#4a5155';
        x.lineWidth = 0.8;
        x.beginPath(); x.moveTo(xx, yy);
        x.quadraticCurveTo(xx + ww * 0.5, yy + (r() - 0.5) * 5, xx + ww, yy + (r() - 0.5) * 2);
        x.stroke();
      }
    } else if (th.pattern === 'crackle') {
      x.globalAlpha = 0.2;
      for (let i = 0; i < 900; i++) {
        const xx = r() * CW, yy = r() * CH, rr = 2 + r() * 7;
        x.strokeStyle = r() > 0.45 ? '#000' : '#3a4141';
        x.lineWidth = 0.7;
        x.beginPath(); x.arc(xx, yy, rr, r() * TAU, r() * TAU + 1.6 + r()); x.stroke();
      }
    } else if (th.pattern === 'mottle') {
      x.globalAlpha = 0.10;
      for (let i = 0; i < 260; i++) {
        x.fillStyle = r() > 0.5 ? '#111813' : '#a0aa9c';
        x.beginPath(); x.ellipse(r() * CW, r() * CH, 8 + r() * 28, 4 + r() * 12, r() * TAU, 0, TAU); x.fill();
      }
    } else {
      x.globalAlpha = 0.13;
      for (let i = 0; i < 900; i++) {
        x.fillStyle = r() > 0.5 ? '#0f1511' : '#8c978b';
        x.beginPath(); x.arc(r() * CW, r() * CH, 0.6 + r() * 1.8, 0, TAU); x.fill();
      }
    }
    x.globalAlpha = 1;
    // soft vignette and edge seam
    const vg = x.createRadialGradient(CW * 0.5, CH * 0.42, CH * 0.2, CW * 0.5, CH * 0.5, CW * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.24)');
    x.fillStyle = vg; x.fillRect(0, 0, CW, CH);
    x.strokeStyle = th.seam; x.lineWidth = 5; x.strokeRect(2.5, 2.5, CW - 5, CH - 5);
    x.strokeStyle = th.edge; x.lineWidth = 1; x.globalAlpha = 0.55; x.strokeRect(6.5, 6.5, CW - 13, CH - 13); x.globalAlpha = 1;
    // rivets / panel screws along the frame
    for (let i = 0; i < 28; i++) {
      const px = 19 + (i % 14) * ((CW - 38) / 13), py = i < 14 ? 16 : CH - 16;
      x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.arc(px + 1, py + 1, 2.6, 0, TAU); x.fill();
      x.fillStyle = th.rivet; x.beginPath(); x.arc(px, py, 2.2, 0, TAU); x.fill();
      x.fillStyle = 'rgba(255,255,255,.22)'; x.beginPath(); x.arc(px - 0.7, py - 0.7, 0.8, 0, TAU); x.fill();
    }
    // two vertical panel seams
    x.strokeStyle = th.seam; x.globalAlpha = 0.65; x.lineWidth = 2;
    x.beginPath(); x.moveTo(690, 8); x.lineTo(690, CH - 8); x.stroke();
    x.globalAlpha = 0.3; x.strokeStyle = th.edge; x.lineWidth = 1;
    x.beginPath(); x.moveTo(692.5, 8); x.lineTo(692.5, CH - 8); x.stroke();
    x.globalAlpha = 1;
    return c;
  }
  const panelBg = makePanelBg();

  /* --------------------------------------------------------- reticles */
  function makeReticle(kind) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const x = c.getContext('2d');
    x.translate(128, 128);
    x.lineCap = 'round'; x.lineJoin = 'round';
    const col = kind === 'revi' ? '#fff2d2' : kind === 'pbp' ? '#e6f3b4'
      : kind === 'type3' ? '#ffc27c' : kind === 'mk2' ? '#ffe08a' : kind === 'hud' ? '#7dffb0' : '#ffd27a';
    x.strokeStyle = col; x.fillStyle = col;
    x.shadowColor = col; x.shadowBlur = 6;
    const ring = (r, lw, dash) => {
      x.lineWidth = lw; x.setLineDash(dash || []);
      x.beginPath(); x.arc(0, 0, r, 0, TAU); x.stroke(); x.setLineDash([]);
    };
    const line = (x1, y1, x2, y2, lw) => {
      x.lineWidth = lw; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    };
    const dot = (r) => { x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); };
    const diamond = (px, py, sz) => {
      x.beginPath(); x.moveTo(px, py - sz); x.lineTo(px + sz, py); x.lineTo(px, py + sz); x.lineTo(px - sz, py); x.closePath(); x.fill();
    };
    if (kind === 'k14') {
      // K-14 gyro gunsight: six-diamond ring, cross and ranging dot
      ring(80, 3.2);
      ring(88, 1.2, [3, 7]);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + Math.PI / 6;
        diamond(Math.cos(a) * 80, Math.sin(a) * 80, 6.2);
      }
      line(-62, 0, -12, 0, 2.6); line(62, 0, 12, 0, 2.6);
      line(0, -62, 0, -12, 2.6); line(0, 62, 0, 12, 2.6);
      line(-26, 0, 26, 0, 1.4); line(0, -26, 0, 26, 1.4);
      dot(4.2);
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const cx = Math.cos(a), sy = Math.sin(a);
        line(cx * 92, sy * 92, cx * 104, sy * 104, 2);
      }
    } else if (kind === 'revi') {
      // Revi 16B: bold outer ring, cross with gap, range arcs and centre dot
      ring(82, 3.4);
      ring(15, 2.2);
      line(-82, 0, -15, 0, 2.8); line(82, 0, 15, 0, 2.8);
      line(0, -82, 0, -15, 2.8); line(0, 50, 0, 15, 2.8);
      line(-27, -27, -15, -15, 2); line(27, -27, 15, -15, 2);
      line(-27, 27, -15, 15, 2); line(27, 27, 15, 15, 2);
      dot(4.6);
      x.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const rr = 45 + i * 10;
        x.beginPath(); x.arc(0, 0, rr, Math.PI * 0.18, Math.PI * 0.36); x.stroke();
      }
      line(-38, 83, -38, 70, 2); line(38, 83, 38, 70, 2);
    } else if (kind === 'mk2') {
      // British Mk II gyro sight: outer ring, four diamonds, dot and cross bars
      ring(80, 3.0);
      ring(48, 1.6, [2, 5]);
      line(-78, 0, -26, 0, 2.6); line(78, 0, 26, 0, 2.6);
      line(0, -78, 0, -26, 2.6); line(0, 78, 0, 26, 2.6);
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const cx = Math.cos(a), sy = Math.sin(a);
        diamond(cx * 80, sy * 80, 6.4);
        line(cx * 46, sy * 46, cx * 22, sy * 22, 1.8);
      }
      dot(4.4);
      // lower range ladder
      for (let i = 0; i < 4; i++) line(-10 + i * 7, 92, -10 + i * 7, 82, 1.6);
    } else if (kind === 'hud') {
      // modern forward HUD: boresight cross, heading scale and pitch ladder
      ring(86, 1.6, [10, 6]);
      ring(10, 2.4);
      line(-70, 0, -12, 0, 2.2); line(70, 0, 12, 0, 2.2);
      line(0, -70, 0, -12, 2.2); line(0, 54, 0, 12, 2.2);
      for (let i = 1; i <= 3; i++) {
        const yy = 26 + i * 15;
        line(-26 + i * 4, yy, 26 - i * 4, yy, 1.6);
        line(0, yy, 0, yy - 5, 1.6);
      }
      for (let i = 0; i < 5; i++) {
        const xx = -44 + i * 22;
        line(xx, 96, xx, 88, 1.6);
      }
      dot(3.4);
    } else if (kind === 'pbp') {
      // Soviet PBP-1 reflector: luminous ring and cross with long stadia
      ring(78, 3.2);
      ring(26, 2.0);
      line(-98, 0, -26, 0, 2.8); line(98, 0, 26, 0, 2.8);
      line(0, -96, 0, -26, 2.8); line(0, 96, 0, 26, 2.8);
      line(-62, 0, -34, 0, 1.4); line(62, 0, 34, 0, 1.4);
      for (let i = 1; i <= 3; i++) {
        line(-i * 13, 78, -i * 13, 70, 1.8);
        line(i * 13, 78, i * 13, 70, 1.8);
      }
      dot(4.2);
    } else {
      // Type 3 Japanese reflector: ring, inner ring, cross and range ticks
      ring(80, 3.4);
      ring(38, 1.8);
      line(-82, 0, -38, 0, 2.6); line(82, 0, 38, 0, 2.6);
      line(0, -82, 0, -38, 2.6); line(0, 82, 0, 38, 2.6);
      line(-38, 0, -12, 0, 1.8); line(38, 0, 12, 0, 1.8);
      line(0, -38, 0, -12, 1.8); line(0, 38, 0, 12, 1.8);
      dot(4.8);
      for (let i = 0; i < 3; i++) {
        const rr = 52 + i * 10;
        x.lineWidth = 1.8;
        x.beginPath(); x.arc(0, 0, rr, Math.PI * 0.2, Math.PI * 0.38); x.stroke();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    // no mip chain: filtered mip levels smear the sight picture across the
    // whole transparent quad and turn it into a glowing square over the sky
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 1;
    t.needsUpdate = true;
    return t;
  }

  /* ---------------------------------------------------- draw helpers */
  const pt = (cx, cy, r, aDeg) => {
    const a = aDeg * RAD;
    return [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
  };
  const rr = (x, px, py, w, h, rad) => {
    x.beginPath();
    x.moveTo(px + rad, py); x.lineTo(px + w - rad, py); x.quadraticCurveTo(px + w, py, px + w, py + rad);
    x.lineTo(px + w, py + h - rad); x.quadraticCurveTo(px + w, py + h, px + w - rad, py + h);
    x.lineTo(px + rad, py + h); x.quadraticCurveTo(px, py + h, px, py + h - rad);
    x.lineTo(px, py + rad); x.quadraticCurveTo(px, py, px + rad, py); x.closePath();
  };
  const arc = (cx, cy, r, a0, a1, color, lw) => {
    x.lineWidth = lw; x.strokeStyle = color;
    x.beginPath(); x.arc(cx, cy, r, (a0 - 90) * RAD, (a1 - 90) * RAD); x.stroke();
  };
  const gArc = (cx, cy, r, a0, a1, color, lw) => {
    x.lineWidth = lw; x.strokeStyle = color; x.lineCap = 'butt';
    x.beginPath(); x.arc(cx, cy, r, (a0 - 90) * RAD, (a1 - 90) * RAD); x.stroke();
  };
  const txt = (str, px, py, size, color, align = 'center', weight = 600, base = 'middle') => {
    x.font = font(size, weight); x.fillStyle = color; x.textAlign = align; x.textBaseline = base;
    x.fillText(str, px, py);
  };
  const bezel = (cx, cy, r, small) => {
    x.save();
    // drop shadow
    x.fillStyle = 'rgba(0,0,0,.5)'; x.beginPath(); x.arc(cx + 1.5, cy + 2.5, r * 1.15, 0, TAU); x.fill();
    const g = x.createRadialGradient(cx - r * 0.45, cy - r * 0.5, r * 0.08, cx, cy, r * 1.16);
    g.addColorStop(0, th.bezelHi); g.addColorStop(0.42, th.bezel); g.addColorStop(1, th.bezelLo);
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r * 1.14, 0, TAU); x.fill();
    x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = 1.2; x.stroke();
    x.fillStyle = th.bezelLo; x.beginPath(); x.arc(cx, cy, r * 1.015, 0, TAU); x.fill();
    const fg = x.createRadialGradient(cx - r * 0.25, cy - r * 0.32, r * 0.05, cx, cy, r * 0.97);
    fg.addColorStop(0, th.faceHi); fg.addColorStop(0.55, th.face); fg.addColorStop(1, '#050706');
    x.fillStyle = fg; x.beginPath(); x.arc(cx, cy, r * 0.97, 0, TAU); x.fill();
    // glass sheen
    x.strokeStyle = 'rgba(255,255,255,.10)'; x.lineWidth = r * 0.06;
    x.beginPath(); x.arc(cx, cy, r * 0.86, -2.5, -1.55); x.stroke();
    // bezel screws
    if (!small) {
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 4) + i * Math.PI / 2;
        const sx = cx + Math.cos(a) * r * 1.075, sy = cy + Math.sin(a) * r * 1.075;
        x.fillStyle = '#0a0b0b'; x.beginPath(); x.arc(sx + 0.6, sy + 0.8, 2.5, 0, TAU); x.fill();
        x.fillStyle = th.bezelHi; x.beginPath(); x.arc(sx, sy, 1.8, 0, TAU); x.fill();
        x.strokeStyle = '#111'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(sx - 1.3, sy + 0.5); x.lineTo(sx + 1.3, sy - 0.5); x.stroke();
      }
    }
    x.restore();
  };
  const needle = (cx, cy, angDeg, len, width, color, tail = 0.16) => {
    const a = angDeg * RAD, dx = Math.sin(a), dy = -Math.cos(a);
    x.save();
    x.strokeStyle = 'rgba(0,0,0,.65)'; x.lineWidth = width + 2.4; x.lineCap = 'butt';
    x.beginPath(); x.moveTo(cx - dx * len * tail + 1.2, cy - dy * len * tail + 1.6); x.lineTo(cx + dx * len + 1.2, cy + dy * len + 1.6); x.stroke();
    x.strokeStyle = color; x.lineWidth = width; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - dx * len * tail, cy - dy * len * tail); x.lineTo(cx + dx * len, cy + dy * len); x.stroke();
    x.fillStyle = th.bezelLo; x.beginPath(); x.arc(cx, cy, width * 1.15, 0, TAU); x.fill();
    x.fillStyle = th.bezelHi; x.beginPath(); x.arc(cx - width * 0.2, cy - width * 0.25, width * 0.45, 0, TAU); x.fill();
    x.restore();
  };

  // standard 270-degree aircraft dial scale
  const A0 = -135, SW = 270;
  const uAng = (u) => A0 + clamp(u, 0, 1.03) * SW;
  function ringTicks(cx, cy, r, n, len, color, lw, a0 = A0, sweep = SW, inner = 0.88) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * sweep;
      const [x1, y1] = pt(cx, cy, r * inner, a);
      const [x2, y2] = pt(cx, cy, r, a);
      x.strokeStyle = color; x.lineWidth = lw; x.lineCap = 'butt';
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
  }

  /* --------------------------------------------------------- gauges */
  // Every instrument is split into a static layer (bezel, scale, ticks,
  // numerals) that is painted once into the cached panel background, and a
  // dynamic layer (needles, live readouts) drawn on each panel refresh. The
  // panel looks identical but a refresh no longer redraws hundreds of static
  // vector strokes and glyphs on the main thread.

  function sSpeed(cx, cy, r) {
    bezel(cx, cy, r);
    const max = metric ? 800 : 500, step = metric ? 100 : 50, n = max / step;
    gArc(cx, cy, r * 0.80, A0, A0 + SW, 'rgba(255,255,255,.10)', r * 0.1);
    gArc(cx, cy, r * 0.80, A0, A0 + 0.1 * SW, th.red, r * 0.085);
    gArc(cx, cy, r * 0.80, uAng(0.2), uAng(0.82), th.accent, r * 0.06);
    gArc(cx, cy, r * 0.80, uAng(0.86), uAng(1.0), th.red, r * 0.06);
    for (let i = 0; i <= n * 2; i++) {
      const major = i % 2 === 0, a = A0 + (i / (n * 2)) * SW;
      const [x1, y1] = pt(cx, cy, r * (major ? 0.76 : 0.82), a);
      const [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = major ? 2 : 1; x.lineCap = 'butt';
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      if (major) {
        const [tx, ty] = pt(cx, cy, r * 0.61, a);
        txt(String((i / 2) * step), tx, ty, r * 0.235, th.mark, 'center', 700);
      }
    }
  }
  function dSpeed(cx, cy, r, st) {
    const max = metric ? 800 : 500;
    const val = metric ? st.kmh : st.mph;
    needle(cx, cy, uAng(val / max), r * 0.8, Math.max(2.6, r * 0.07), th.mark);
    txt('AIRSPEED', cx, cy + r * 0.34, r * 0.175, th.markDim, 'center', 700);
    txt(metric ? 'KM/H' : 'MPH', cx, cy + r * 0.52, r * 0.19, th.txt, 'center', 700);
  }

  function sHorizon(cx, cy, r) {
    bezel(cx, cy, r);
    for (const a of [-60, -30, 0, 30, 60]) {
      const [x1, y1] = pt(cx, cy, r * 0.75, a);
      const [x2, y2] = pt(cx, cy, r * 0.85, a);
      x.strokeStyle = th.mark; x.lineWidth = a === 0 ? 2 : 1.2;
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
  }
  function dHorizon(cx, cy, r, st) {
    x.save();
    x.beginPath(); x.arc(cx, cy, r * 0.79, 0, TAU); x.clip();
    x.translate(cx, cy);
    x.rotate(-st.bank);
    const py = clamp(st.pitch, -0.75, 0.75) * r * 1.55;
    // sky
    const sky = x.createLinearGradient(0, -r * 1.4 + py, 0, py);
    sky.addColorStop(0, '#2b6598'); sky.addColorStop(1, '#6fa5c8');
    x.fillStyle = sky; x.fillRect(-r * 1.6, -r * 2.2 + py, r * 3.2, r * 2.2);
    const grd = x.createLinearGradient(0, py, 0, r * 1.4 + py);
    grd.addColorStop(0, '#6c583f'); grd.addColorStop(1, '#2f281f');
    x.fillStyle = grd; x.fillRect(-r * 1.6, py, r * 3.2, r * 2.2);
    // pitch ladder
    x.strokeStyle = 'rgba(240,240,230,.75)'; x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(-r * 1.5, py); x.lineTo(r * 1.5, py); x.stroke();
    for (let k = -3; k <= 3; k++) {
      if (!k) continue;
      const yy = py - k * r * 0.36;
      const ww = r * (k % 2 === 0 ? 0.46 : 0.28);
      x.strokeStyle = 'rgba(240,240,230,.5)'; x.lineWidth = 1.2;
      x.beginPath(); x.moveTo(-ww, yy); x.lineTo(ww, yy); x.stroke();
    }
    x.restore();
    // bank pointer at top
    x.save();
    const [px, pyy] = pt(cx, cy, r * 0.7, -st.bank / RAD);
    x.fillStyle = th.amber; x.beginPath();
    x.moveTo(px, pyy + 2); x.lineTo(px - 4, pyy - 7); x.lineTo(px + 4, pyy - 7); x.closePath(); x.fill();
    x.restore();
    // fixed aircraft reference
    x.strokeStyle = th.amber; x.lineWidth = Math.max(2.4, r * 0.06); x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - r * 0.42, cy); x.lineTo(cx - r * 0.13, cy); x.lineTo(cx - r * 0.06, cy + r * 0.08); x.stroke();
    x.beginPath(); x.moveTo(cx + r * 0.42, cy); x.lineTo(cx + r * 0.13, cy); x.lineTo(cx + r * 0.06, cy + r * 0.08); x.stroke();
    x.fillStyle = th.amber; x.beginPath(); x.arc(cx, cy, r * 0.045, 0, TAU); x.fill();
    txt('HORIZON', cx, cy + r * 0.62, r * 0.16, th.markDim, 'center', 700);
  }

  function sAlt(cx, cy, r) {
    bezel(cx, cy, r);
    // numerals 0-9
    for (let i = 0; i < 10; i++) {
      const a = A0 + (i / 10) * SW;
      const [x1, y1] = pt(cx, cy, r * 0.8, a), [x2, y2] = pt(cx, cy, r * 0.92, a);
      x.strokeStyle = th.mark; x.lineWidth = 2; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.65, a);
      txt(String(i), tx, ty, r * 0.235, th.mark, 'center', 700);
    }
    for (let i = 0; i < 50; i++) {
      if (i % 5 === 0) continue;
      const a = A0 + (i / 50) * SW;
      const [x1, y1] = pt(cx, cy, r * 0.85, a), [x2, y2] = pt(cx, cy, r * 0.91, a);
      x.strokeStyle = th.markDim; x.lineWidth = 1; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
  }
  function dAlt(cx, cy, r, st) {
    const alt = metric ? st.altM : st.altFt;
    const unitLbl = metric ? 'M' : 'FT';
    const unitsPerRev = metric ? 1000 : 1000;
    const longDiv = metric ? 100 : 100;
    const fracLong = (((alt / longDiv) % 10) + 10) % 10 / 10;
    const fracShort = (((alt / unitsPerRev) % 10) + 10) % 10 / 10;
    needle(cx, cy, uAng(fracShort), r * 0.42, Math.max(4.4, r * 0.13), th.mark);
    needle(cx, cy, uAng(fracLong), r * 0.79, Math.max(2.4, r * 0.06), th.mark);
    // Kollsman / numeric window
    x.save(); x.fillStyle = '#050707'; rr(x, cx - r * 0.42, cy + r * 0.22, r * 0.84, r * 0.3, 3); x.fill();
    x.strokeStyle = th.bezelHi; x.lineWidth = 1; x.stroke();
    txt(String(Math.round(alt)).padStart(metric ? 4 : 5, '0'), cx, cy + r * 0.375, r * 0.2, th.mark, 'center', 700);
    x.restore();
    txt('ALT ' + unitLbl, cx, cy - r * 0.58, r * 0.15, th.markDim, 'center', 700);
  }

  function sTurn(cx, cy, r) {
    bezel(cx, cy, r);
    // bank arc across the upper half
    gArc(cx, cy, r * 0.64, -54, 54, th.markDim, r * 0.045);
    for (let i = -3; i <= 3; i++) {
      const a = i * 18, [x1, y1] = pt(cx, cy, r * 0.64, a);
      // short radial marks drawn straight for a clean period look
      x.strokeStyle = th.mark; x.lineWidth = i === 0 ? 2.4 : 1.4;
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x1 + (i === 0 ? 0 : Math.sign(i) * r * 0.05), y1 + (i === 0 ? -r * 0.08 : -r * 0.02)); x.stroke();
    }
    txt('L', cx - r * 0.58, cy - r * 0.23, r * 0.22, th.markDim, 'center', 700);
    txt('R', cx + r * 0.58, cy - r * 0.23, r * 0.22, th.markDim, 'center', 700);
    // inclinometer
    x.strokeStyle = th.markDim; x.lineWidth = 1.4;
    x.beginPath(); x.arc(cx, cy + r * 0.46, r * 0.45, Math.PI * 1.18, Math.PI * 1.82); x.stroke();
    txt('TURN', cx, cy + r * 0.72, r * 0.155, th.markDim, 'center', 700);
  }
  function dTurn(cx, cy, r, st) {
    // miniature aircraft banked with the real one
    x.save(); x.translate(cx, cy - r * 0.06); x.rotate(clamp(st.bank, -1.2, 1.2));
    x.fillStyle = th.mark;
    x.beginPath(); x.moveTo(0, -r * 0.14); x.lineTo(r * 0.05, r * 0.02); x.lineTo(r * 0.36, r * 0.06);
    x.lineTo(r * 0.36, r * 0.12); x.lineTo(r * 0.05, r * 0.09); x.lineTo(r * 0.03, r * 0.19);
    x.lineTo(r * 0.13, r * 0.23); x.lineTo(r * 0.13, r * 0.27); x.lineTo(0, r * 0.235);
    x.lineTo(-r * 0.13, r * 0.27); x.lineTo(-r * 0.13, r * 0.23); x.lineTo(-r * 0.03, r * 0.19);
    x.lineTo(-r * 0.05, r * 0.09); x.lineTo(-r * 0.36, r * 0.12); x.lineTo(-r * 0.36, r * 0.06);
    x.lineTo(-r * 0.05, r * 0.02); x.closePath(); x.fill();
    x.fillStyle = th.amber; x.beginPath(); x.arc(0, 0, r * 0.035, 0, TAU); x.fill();
    x.restore();
    // inclinometer ball
    const off = clamp(st.beta * 5 + (st.rates ? -st.rates.roll * 0.035 : 0), -1, 1);
    const bx = cx + off * r * 0.32, by = cy + r * 0.5 + Math.abs(off) * r * 0.11;
    x.fillStyle = '#060808'; x.beginPath(); x.arc(bx, by, r * 0.085, 0, TAU); x.fill();
    x.fillStyle = th.mark; x.beginPath(); x.arc(bx, by, r * 0.06, 0, TAU); x.fill();
  }

  // heading tick card, pre-rendered at 2x and rotated under the fixed lubber line
  const HDG_CARD = (() => {
    const r = 43;
    const R = Math.ceil(r * 0.9) + 4;
    const c = document.createElement('canvas');
    c.width = c.height = R * 4;
    const g = c.getContext('2d');
    g.scale(2, 2);
    g.translate(R, R);
    g.lineCap = 'butt';
    for (let deg = 0; deg < 360; deg += 5) {
      const a = deg * RAD, major = deg % 30 === 0, mid = deg % 10 === 0;
      const sx = Math.sin(a), sy = -Math.cos(a);
      g.strokeStyle = major ? th.mark : th.markDim; g.lineWidth = major ? 2.2 : mid ? 1.5 : 1;
      g.beginPath(); g.moveTo(sx * r * 0.74, sy * r * 0.74); g.lineTo(sx * r * (major ? 0.86 : mid ? 0.82 : 0.79), sy * r * (major ? 0.86 : mid ? 0.82 : 0.79)); g.stroke();
    }
    return { canvas: c, R };
  })();

  function sHeading(cx, cy, r) {
    bezel(cx, cy, r);
    // fixed lubber line and aircraft dot
    x.fillStyle = th.amber; x.beginPath(); x.moveTo(cx, cy - r * 0.8); x.lineTo(cx - r * 0.08, cy - r * 0.94); x.lineTo(cx + r * 0.08, cy - r * 0.94); x.closePath(); x.fill();
    x.strokeStyle = th.mark; x.lineWidth = 1.5; x.beginPath(); x.arc(cx, cy, r * 0.18, 0, TAU); x.stroke();
    x.beginPath(); x.moveTo(cx - r * 0.24, cy); x.lineTo(cx - r * 0.08, cy); x.moveTo(cx + r * 0.24, cy); x.lineTo(cx + r * 0.08, cy);
    x.moveTo(cx, cy - r * 0.24); x.lineTo(cx, cy - r * 0.08); x.stroke();
  }
  function dHeading(cx, cy, r, st) {
    const R = HDG_CARD.R;
    x.save();
    x.beginPath(); x.arc(cx, cy, r * 0.8, 0, TAU); x.clip();
    // rotating tick card (drawn at 2x, shown at metric radius r/43)
    x.save(); x.translate(cx, cy); x.rotate(-(st.hdg || 0));
    const k = r / 43;
    x.drawImage(HDG_CARD.canvas, -R * k, -R * k, R * 2 * k, R * 2 * k);
    x.restore();
    // upright numbers on the compass card
    const hdg = ((st.hdg || 0) * 180 / Math.PI + 360) % 360;
    for (let deg = 0; deg < 360; deg += 30) {
      const ang = (deg - hdg) * RAD;
      const px = cx + Math.sin(ang) * r * 0.58, py = cy - Math.cos(ang) * r * 0.58;
      const label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg / 10);
      txt(label, px, py, deg % 90 === 0 ? r * 0.25 : r * 0.19, deg % 90 === 0 ? th.amber : th.mark, 'center', 700);
    }
    x.restore();
    txt('GYRO COMPASS', cx, cy + r * 0.56, r * 0.12, th.markDim, 'center', 700);
  }

  function sVsi(cx, cy, r) {
    bezel(cx, cy, r);
    const maxV = metric ? 15 : 20; // m/s or hundreds of ft/min
    const ticks = metric ? [-15, -10, -5, 0, 5, 10, 15] : [-20, -10, 0, 10, 20];
    for (let i = -maxV; i <= maxV; i += (metric ? 2.5 : 2.5)) {
      const major = ticks.includes(i), a = (i / maxV) * 135;
      const [x1, y1] = pt(cx, cy, r * (major ? 0.78 : 0.84), a);
      const [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = major ? 2 : 1; x.lineCap = 'butt';
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
    for (const tk of ticks) {
      const a = (tk / maxV) * 135, [tx, ty] = pt(cx, cy, r * 0.62, a);
      txt((tk > 0 ? '+' : '') + tk, tx, ty, r * 0.2, th.mark, 'center', 700);
    }
    gArc(cx, cy, r * 0.805, 0, 100, th.accent, r * 0.05);
  }
  function dVsi(cx, cy, r, st) {
    const maxV = metric ? 15 : 20;
    const val = metric ? st.vy : st.fpm / 100;
    needle(cx, cy, clamp(val / maxV, -1.05, 1.05) * 135, r * 0.79, Math.max(2.5, r * 0.065), th.mark);
    txt('VERT SPEED', cx, cy + r * 0.52, r * 0.15, th.markDim, 'center', 700);
    txt(metric ? 'M/S' : '100 FT/MIN', cx, cy + r * 0.68, r * 0.13, th.markDim, 'center', 700);
  }

  function sRpm(cx, cy, r) {
    bezel(cx, cy, r, true);
    const mx = th.rpmMax;
    gArc(cx, cy, r * 0.82, uAng(0.42), uAng(0.84), th.accent, r * 0.09);
    gArc(cx, cy, r * 0.82, uAng(0.885), uAng(1.0), th.red, r * 0.09);
    for (let i = 0; i <= 6; i++) {
      const a = uAng(i / 6);
      const [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = 1.8; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.58, a);
      txt(String(Math.round((i / 6) * mx / 100)), tx, ty, r * 0.26, th.mark, 'center', 700);
    }
    for (let i = 0; i <= 24; i++) {
      if (i % 4 === 0) continue;
      const a = uAng(i / 24), [x1, y1] = pt(cx, cy, r * 0.83, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.markDim; x.lineWidth = 0.9; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
  }
  function dRpm(cx, cy, r, st) {
    const mx = th.rpmMax, val = 620 + st.thr * (mx - 620) + Math.sin(st.time * 1.7) * 12;
    needle(cx, cy, uAng(val / mx), r * 0.78, 2.4, th.mark);
    txt('RPM \u00d7100', cx, cy + r * 0.52, r * 0.22, th.markDim, 'center', 700);
  }

  function boostLabels() {
    if (units === 'de') return [0.4, 0.8, 1.2, 1.6];
    if (units === 'su' || units === 'jp') return [200, 500, 800, 1100];
    return [10, 25, 40, 55, 70];
  }
  function sBoost(cx, cy, r) {
    bezel(cx, cy, r, true);
    const labels = boostLabels();
    gArc(cx, cy, r * 0.82, uAng(0), uAng(0.82), th.accent, r * 0.075);
    gArc(cx, cy, r * 0.82, uAng(0.9), uAng(1.0), th.red, r * 0.075);
    for (let i = 0; i < labels.length; i++) {
      const u = i / (labels.length - 1), a = uAng(u);
      const [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = 1.8; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.58, a);
      txt(String(labels[i]), tx, ty, r * 0.235, th.mark, 'center', 700);
    }
  }
  function dBoost(cx, cy, r, st) {
    // manifold pressure / boost, country-specific units
    let val, ang, lbl = th.label;
    if (units === 'de') { val = 0.55 + st.thr * 0.95; ang = (val - 0.4) / 1.2; }
    else if (units === 'su' || units === 'jp') { val = 240 + st.thr * 820; ang = (val - 200) / 900; }
    else { val = 10 + st.thr * 54; ang = (val - 10) / 60; }
    needle(cx, cy, uAng(ang), r * 0.78, 2.4, th.mark);
    txt(lbl, cx, cy + r * 0.46, r * 0.21, th.markDim, 'center', 700);
    txt(th.unit2, cx, cy + r * 0.64, r * 0.185, th.markDim, 'center', 700);
  }

  function sFuel(cx, cy, r) {
    bezel(cx, cy, r, true);
    gArc(cx, cy, r * 0.82, uAng(0.02), uAng(0.2), th.red, r * 0.085);
    gArc(cx, cy, r * 0.82, uAng(0.2), uAng(0.92), th.accent, r * 0.06);
    for (let i = 0; i <= 4; i++) {
      const a = uAng(i / 4), [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = 1.8; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.55, a);
      txt(String(i * 25), tx, ty, r * 0.24, th.mark, 'center', 700);
    }
  }
  function dFuel(cx, cy, r, st) {
    const f = clamp(0.92 - st.time * 0.00018 - st.thr * 0.02 + Math.sin(st.time * 0.05) * 0.004, 0.05, 1);
    needle(cx, cy, uAng(f), r * 0.78, 2.4, th.mark);
    txt(th.fuelUnit, cx, cy + r * 0.48, r * (th.fuelUnit.length > 6 ? 0.19 : 0.24), th.markDim, 'center', 600);
  }

  function sOil(cx, cy, r) {
    bezel(cx, cy, r, true);
    const mn = th.oilMin, mx = th.oilMax, u = (v) => (v - mn) / (mx - mn);
    gArc(cx, cy, r * 0.82, uAng(u(th.oilGreen0)), uAng(u(th.oilGreen1)), th.accent, r * 0.085);
    gArc(cx, cy, r * 0.82, uAng(0.88), uAng(1.0), th.red, r * 0.085);
    const n = 4, step = (mx - mn) / n;
    for (let i = 0; i <= n; i++) {
      const a = uAng(i / n), [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = 1.8; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.56, a);
      txt(String(Math.round(mn + step * i)), tx, ty, r * 0.235, th.mark, 'center', 700);
    }
  }
  function dOil(cx, cy, r, st) {
    const val = units === 'us'
      ? 142 + st.thr * 60 + Math.sin(st.time * 0.3) * 2
      : 62 + st.thr * 35 + Math.sin(st.time * 0.3) * 1.5;
    const mn = th.oilMin, mx = th.oilMax;
    needle(cx, cy, uAng((val - mn) / (mx - mn)), r * 0.78, 2.4, th.mark);
    txt('OIL ' + th.oilUnit, cx, cy + r * 0.48, r * 0.22, th.markDim, 'center', 700);
  }

  function sClock(cx, cy, r) {
    bezel(cx, cy, r, true);
    for (let i = 0; i < 12; i++) {
      const a = i * 30, [x1, y1] = pt(cx, cy, r * (i % 3 === 0 ? 0.72 : 0.8), a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = i % 3 === 0 ? th.mark : th.markDim; x.lineWidth = i % 3 === 0 ? 2.2 : 1.2;
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
    }
    txt('CLOCK', cx, cy + r * 0.5, r * 0.22, th.markDim, 'center', 700);
  }
  function dClock(cx, cy, r, st) {
    const tsec = (st.clock || 0) + 10 * 3600 + 42 * 60;
    const sec = tsec % 60, min = (tsec / 60) % 60, hr = (tsec / 3600) % 12;
    needle(cx, cy, (hr / 12) * 360, r * 0.46, 3.2, th.mark, 0.1);
    needle(cx, cy, (min / 60) * 360, r * 0.66, 2.4, th.mark, 0.12);
    needle(cx, cy, (sec / 60) * 360, r * 0.7, 1.1, th.red, 0.16);
  }

  function sG(cx, cy, r) {
    bezel(cx, cy, r, true);
    const mx = th.gMax, mn = -4, u = (v) => (v - mn) / (mx - mn);
    gArc(cx, cy, r * 0.82, uAng(u(1)), uAng(u(6)), th.accent, r * 0.07);
    gArc(cx, cy, r * 0.82, uAng(u(6.4)), uAng(u(mx)), th.red, r * 0.07);
    for (let i = 0; i <= 4; i++) {
      const val = -4 + i * 4, a = uAng(u(val));
      const [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.9, a);
      x.strokeStyle = th.mark; x.lineWidth = 1.8; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
      const [tx, ty] = pt(cx, cy, r * 0.57, a);
      txt(String(val), tx, ty, r * 0.23, th.mark, 'center', 700);
    }
  }
  function dG(cx, cy, r, st) {
    const mx = th.gMax, mn = -4, u = (v) => (v - mn) / (mx - mn);
    needle(cx, cy, uAng(u(clamp(st.gLoad, mn, mx))), r * 0.78, 2.4, th.mark);
    txt('ACCEL G', cx, cy + r * 0.5, r * 0.22, th.markDim, 'center', 700);
  }

  /* ------------------------------------------- status / placard panels */
  const WX = 704, WY = 124, WSW = 294, WSH = 108;
  function sWeapons() {
    ctx.save();
    rr(ctx, WX, WY, WSW, WSH, 7); ctx.fillStyle = 'rgba(5,8,7,.55)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 1;
    rr(ctx, WX + 3, WY + 3, WSW - 6, WSH - 6, 5); ctx.stroke();
    txt('ARMAMENT', WX + 13, WY + 15, 12, th.dim, 'left', 700);
    txt('RDS', WX + WSW - 13, WY + 15, 11.5, th.dim, 'right', 700);
    const hy = WY + 92;
    ctx.fillStyle = '#060a09'; rr(ctx, WX + 92, hy - 5, 138, 10, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }
  function dWeapons(st) {
    ctx.save();
    const guns = (st.guns || []).slice(0, 3);
    for (let i = 0; i < guns.length; i++) {
      const g = guns[i], gy = WY + 31 + i * 19;
      const frac = clamp(g.ammo / Math.max(1, g.max), 0, 1);
      ctx.fillStyle = '#060a09'; rr(ctx, WX + 92, gy - 5, 138, 10, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; ctx.stroke();
      txt(g.label || 'GUN', WX + 13, gy, 11.5, frac <= 0.001 ? th.red : th.txt, 'left', 700);
      if (frac > 0.0005) {
        const bw = Math.max(2, 136 * frac);
        ctx.fillStyle = frac < 0.12 ? th.red : frac < 0.35 ? th.amber : th.accent;
        rr(ctx, WX + 93, gy - 4, bw, 8, 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(WX + 95, gy - 3, Math.max(0, bw - 4), 2);
      }
      txt(String(g.ammo), WX + WSW - 13, gy, 12.5, frac <= 0.001 ? th.red : th.mark, 'right', 700);
    }
    const hy = WY + 92;
    const hot = !!st.overheated;
    const flash = hot && (Math.floor((st.time || 0) * 6) % 2 === 0);
    const hcol = hot ? (flash ? '#ffdf9a' : th.red) : (st.heat > 0.62 ? th.amber : th.dim);
    txt(hot ? 'OVERHEAT' : 'HEAT', WX + 13, hy, 11.5, hcol, 'left', 700);
    const hf = clamp(st.heat || 0, 0, 1);
    if (hf > 0.01) {
      const grd = ctx.createLinearGradient(WX + 93, 0, WX + 229, 0);
      grd.addColorStop(0, th.accent); grd.addColorStop(0.55, th.amber); grd.addColorStop(0.82, th.red); grd.addColorStop(1, '#ff7a4a');
      ctx.fillStyle = grd; rr(ctx, WX + 93, hy - 4, Math.max(2, 136 * hf), 8, 2); ctx.fill();
    }
    txt(Math.round(hf * 100) + '%', WX + WSW - 13, hy, 11.5, hcol, 'right', 700);
    ctx.restore();
  }

  function sPlate() {
    const x = 22, y = 238, w = 286, h = 80;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.45)'; rr(ctx, x + 2, y + 3, w, h, 6); ctx.fill();
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, units === 'de' || units === 'su' || units === 'jp' ? '#262c27' : '#1a1c1e');
    g.addColorStop(1, units === 'de' || units === 'su' || units === 'jp' ? '#171c19' : '#0d0f10');
    rr(ctx, x, y, w, h, 6); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = th.plateEdge; ctx.lineWidth = 1.4; ctx.stroke();
    rr(ctx, x + 5, y + 5, w - 10, h - 10, 4); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; ctx.stroke();
    // corner rivets
    for (const [sx, sy] of [[x + 13, y + 13], [x + w - 13, y + 13], [x + 13, y + h - 13], [x + w - 13, y + h - 13]]) {
      ctx.fillStyle = '#070909'; ctx.beginPath(); ctx.arc(sx + 0.8, sy + 0.9, 2.7, 0, TAU); ctx.fill();
      ctx.fillStyle = th.plateEdge; ctx.beginPath(); ctx.arc(sx, sy, 2.0, 0, TAU); ctx.fill();
    }
    const parts = String(cp.plate || spec.full || '').split(/\s{2,}/);
    const modelName = parts[0] || '';
    const serial = parts[1] || '';
    // fit the model designation to the plate width
    let fs = 17;
    ctx.font = font(fs, 700);
    while (ctx.measureText(modelName).width > 186 && fs > 11.5) { fs -= 0.5; ctx.font = font(fs, 700); }
    txt(modelName, x + 24, y + 23, fs, th.txt, 'left', 700);
    if (serial) txt(serial, x + w - 24, y + 23, 13, th.txt, 'right', 600);
    const rightTxt = 'LOAD LIMIT ' + Number(spec.gLimit || 6).toFixed(1) + ' G  \u00b7  ' + String(spec.year || '');
    const leftTxt = 'PILOT  ' + String(spec.pilot || '');
    let ps = 10.5;
    ctx.font = font(ps, 600);
    while (ctx.measureText(leftTxt).width + ctx.measureText(rightTxt).width > w - 48 && ps > 8) { ps -= 0.5; ctx.font = font(ps, 600); }
    txt(String(spec.operator || ''), x + 24, y + 42, 10.5, th.dim, 'left', 600);
    txt(leftTxt, x + 24, y + 58, ps, th.dim, 'left', 600);
    txt(rightTxt, x + w - 24, y + 58, ps, th.dim, 'right', 600);
    ctx.restore();
  }

  const SWX = 322, SWY = 238, SWW = 368, SWH = 80;
  const SW_LAMPS = [
    ['READY', th.accent], ['STALL', th.amber], ['GUNS HOT', th.red], ['LOW HULL', th.red], ['CANOPY', th.accent],
  ];
  function sSwitches() {
    ctx.save();
    rr(ctx, SWX, SWY, SWW, SWH, 6); ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1; rr(ctx, SWX + 3, SWY + 3, SWW - 6, SWH - 6, 4); ctx.stroke();
    // warning lamp sockets
    for (let i = 0; i < SW_LAMPS.length; i++) {
      const lx = SWX + 40 + i * 72, ly = SWY + 20;
      ctx.fillStyle = '#080b0a'; ctx.beginPath(); ctx.arc(lx, ly, 8.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = th.bezelHi; ctx.lineWidth = 1.4; ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.beginPath(); ctx.moveTo(SWX + 12, SWY + 46); ctx.lineTo(SWX + SWW - 12, SWY + 46); ctx.stroke();
    const sw = ['BATTERY', 'GENERATOR', 'GUNS', 'MIXTURE'];
    for (let i = 0; i < sw.length; i++) {
      const sx = SWX + 55 + i * 86, sy = SWY + 62;
      ctx.fillStyle = '#0a0c0b'; ctx.beginPath(); ctx.arc(sx, sy, 8, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.stroke();
      const up = i !== 2; // gun switch off until live? purely decorative
      ctx.strokeStyle = '#b9b6aa'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx, sy + (up ? -2 : 2)); ctx.lineTo(sx + (up ? 7 : -7), sy + (up ? -13 : 9)); ctx.stroke();
      ctx.fillStyle = th.bezelHi; ctx.beginPath(); ctx.arc(sx + (up ? 7 : -7), sy + (up ? -13 : 9), 2.6, 0, TAU); ctx.fill();
      txt(sw[i], sx + 14, sy + 3, 8.8, th.dim, 'left', 600);
    }
    ctx.restore();
  }
  function dSwitches(st) {
    ctx.save();
    const on = [
      !st.stalled && !st.overheated && st.hullFrac > 0.3,
      !!st.stalled,
      !!st.overheated,
      st.hullFrac < 0.34,
      true,
    ];
    for (let i = 0; i < SW_LAMPS.length; i++) {
      const name = SW_LAMPS[i][0], color = SW_LAMPS[i][1], lit = on[i];
      const lx = SWX + 40 + i * 72, ly = SWY + 20;
      if (lit) {
        const blink = name === 'STALL' && Math.floor((st.time || 0) * 7) % 2 === 0;
        if (!(name === 'STALL' && blink)) {
          const gg = ctx.createRadialGradient(lx - 2, ly - 2, 0.5, lx, ly, 7.2);
          gg.addColorStop(0, '#fff8e0'); gg.addColorStop(0.35, color); gg.addColorStop(1, color);
          ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(lx, ly, 6.2, 0, TAU); ctx.fill();
          ctx.shadowColor = color; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(lx, ly, 4, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = '#2a2a22'; ctx.beginPath(); ctx.arc(lx, ly, 6.2, 0, TAU); ctx.fill();
        }
      } else {
        ctx.fillStyle = '#161b18'; ctx.beginPath(); ctx.arc(lx, ly, 6.2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.beginPath(); ctx.arc(lx - 2, ly - 2, 1.8, 0, TAU); ctx.fill();
      }
      txt(name, lx, SWY + 38, 8.8, lit ? th.txt : th.dim, 'center', 700);
    }
    ctx.restore();
  }

  const O2X = 704, O2Y = 238, O2W = 294, O2H = 80;
  function sO2() {
    ctx.save();
    rr(ctx, O2X, O2Y, O2W, O2H, 6); ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1; rr(ctx, O2X + 3, O2Y + 3, O2W - 6, O2H - 6, 4); ctx.stroke();
    const cx = O2X + 42, cy = O2Y + 40, r = 25;
    bezel(cx, cy, r, true);
    gArc(cx, cy, r * 0.82, uAng(0.1), uAng(0.9), th.accent, r * 0.085);
    for (let i = 0; i <= 4; i++) {
      const a = uAng(i / 4), [x1, y1] = pt(cx, cy, r * 0.78, a), [x2, y2] = pt(cx, cy, r * 0.92, a);
      ctx.strokeStyle = th.mark; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    txt('O2', cx, cy + r * 0.4, r * 0.34, th.mark, 'center', 700);
    txt('OXYGEN', O2X + 84, O2Y + 24, 13.5, th.txt, 'left', 700);
    // hazard placard
    ctx.fillStyle = th.amber; rr(ctx, O2X + O2W - 68, O2Y + 16, 52, 5, 2); ctx.fill();
    txt('EMERGENCY', O2X + O2W - 42, O2Y + 34, 9, th.dim, 'center', 700);
    ctx.fillStyle = '#0a0c0b'; rr(ctx, O2X + O2W - 62, O2Y + 44, 40, 20, 3); ctx.fill();
    ctx.fillStyle = th.red; ctx.beginPath(); ctx.arc(O2X + O2W - 42, O2Y + 54, 5.5, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function dO2(st) {
    const cx = O2X + 42, cy = O2Y + 40, r = 25;
    const frac = clamp(st.oxygen != null ? st.oxygen : 0.82, 0, 1);
    needle(cx, cy, uAng(frac), r * 0.76, 2.4, th.mark);
    txt('SUPPLY  ' + Math.round(frac * 100) + '%', O2X + 84, O2Y + 44, 11.5, th.dim, 'left', 600);
    txt('PRESSURE  ' + Math.round(120 + frac * 60) + ' ATM', O2X + 84, O2Y + 58, 11, th.dim, 'left', 600);
  }

  /* ----------------------------------------------------- panel draw */
  function paintPanelStatic() {
    withCtx(panelBg.getContext('2d'), () => {
      sSpeed(88, 65, 43); sHorizon(254, 65, 43); sAlt(420, 65, 43);
      sTurn(586, 65, 43); sHeading(752, 65, 43); sVsi(918, 65, 43);
      sRpm(70, 176, 29); sBoost(178, 176, 29); sFuel(286, 176, 29);
      sOil(394, 176, 29); sClock(502, 176, 29); sG(610, 176, 29);
      sWeapons(); sPlate(); sSwitches(); sO2();
    });
  }
  if (!spec.jet) paintPanelStatic();

  function jetPanel(st) {
    const cyan='#7adce9', green='#8effb2', amber='#ffc25c', white='#deefff';
    const text=(v,x,y,size=15,color=white)=>{
      ctx.fillStyle=color; ctx.font='bold '+size+'px monospace'; ctx.fillText(v,x,y);
    };
    const line=(x,y,w,h,color)=>{
      ctx.fillStyle=color; ctx.fillRect(x,y,w,h);
    };
    ctx.save();
    ctx.drawImage(panelBg,0,0);
    for(const [x,w] of [[30,272],[322,380],[722,272]]) {
      line(x,17,w,286,'#080b0e'); line(x+6,23,w-12,274,'#0a1d24');
      ctx.strokeStyle='#425462'; ctx.strokeRect(x,17,w,286);
    }
    text('FLIGHT',50,49,15,cyan); text(spec.name,169,49,16);
    const rows=[['SPD',Math.round(st.kmh)+' KM/H'],['ALT',Math.round(st.altM)+' M'],
      ['G',st.gLoad.toFixed(1)],['V/S',Math.round(st.vy)+' M/S'],
      ['PWR',st.burn?'AB':Math.round(st.thr*100)+'%'],['HULL',Math.round(st.hullFrac*100)+'%']];
    rows.forEach(([key,value],i)=>{
      text(key,50,82+34*i,16,cyan); text(value,124,82+34*i,21,key==='HULL'&&st.hullFrac<.35?amber:green);
    });
    ctx.save(); ctx.beginPath(); ctx.rect(328,23,368,274); ctx.clip();
    ctx.translate(512,151); ctx.rotate(-st.bank);
    const horizon=st.pitch*175;
    line(-380,-600,760,600+horizon,'#20567a');
    line(-380,horizon,760,600,'#694a2f');
    line(-380,horizon,760,2,white);
    for(let i=-8;i<=8;i++) if(i){
      const y=horizon-i*31;
      line(-40,y,80,1,white); text(i*10,49,y+5,13);
    }
    ctx.restore();
    line(452,151,46,4,amber); line(526,151,46,4,amber);line(510,149,5,6,amber);
    line(450,25,124,32,'#061621'); text('HDG '+String(Math.round(st.hdg*180/Math.PI+360)%360).padStart(3,'0'),470,48,19,green);
    text('STORES',744,49,15,cyan); text('Q / F',900,49,15,cyan);
    st.missiles.forEach((m,i)=>{
      const y=81+26*i, col=m.sel?amber:green;
      text((m.sel?'> ':'  ')+m.short.toUpperCase(),742,y,17,col); text(m.ammo,949,y,17,col);
    });
    text('GUN  '+st.guns.reduce((n,g)=>n+g.ammo,0),746,184,16);
    text('CM  '+st.flares,875,184,16);
    line(746,199,220,5,'#344853'); line(746,199,220*st.heat,5,amber);
    text(st.threat?'MISSILE ALERT':st.lock.locked?'LOCK  '+st.lock.tgt:'SCAN',746,242,19,st.threat?amber:green);
    text(st.stalled?'STALL':st.overheated?'GUNS HOT':'SYS   ONLINE',746,271,15,cyan);
    ctx.restore();
    panelTex.needsUpdate=true;
  }

  function drawPanel(st) {
    if (spec.jet) return jetPanel(st);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    ctx.drawImage(panelBg, 0, 0);
    dSpeed(88, 65, 43, st);
    dHorizon(254, 65, 43, st);
    dAlt(420, 65, 43, st);
    dTurn(586, 65, 43, st);
    dHeading(752, 65, 43, st);
    dVsi(918, 65, 43, st);
    dRpm(70, 176, 29, st);
    dBoost(178, 176, 29, st);
    dFuel(286, 176, 29, st);
    dOil(394, 176, 29, st);
    dClock(502, 176, 29, st);
    dG(610, 176, 29, st);
    dWeapons(st);
    dSwitches(st);
    dO2(st);
    panelTex.needsUpdate = true;
  }

  /* ===================================================== 3D cockpit */
  const group = new THREE.Group();
  group.name = 'cockpit-' + spec.id;
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const frameHex = (cp.frame != null ? cp.frame : 0x4d583f);
  const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f).getHex();
  const matFrame = new THREE.MeshLambertMaterial({ color: shade(frameHex, 0.95), emissive: shade(frameHex, 0.10) });
  const matFrameD = new THREE.MeshLambertMaterial({ color: shade(frameHex, 0.62), emissive: shade(frameHex, 0.09) });
  const matPad = new THREE.MeshLambertMaterial({ color: 0x3a352c, emissive: 0x0c0b09 });
  const matPadHi = new THREE.MeshLambertMaterial({ color: 0x4a4337, emissive: 0x0c0b09 });
  const matBlack = new THREE.MeshLambertMaterial({ color: 0x1c1f1d, emissive: 0x050606 });
  const matRubber = new THREE.MeshLambertMaterial({ color: 0x151616, emissive: 0x050505 });
  const matMetal = new THREE.MeshPhongMaterial({ color: 0x8a8f8c, shininess: 64, specular: 0x555555 });
  const matMetalD = new THREE.MeshPhongMaterial({ color: 0x4b504e, shininess: 40, specular: 0x333333 });
  // reflector glass: barely-there tint, unlit so it never reads as a dark pane
  const matGlass = new THREE.MeshBasicMaterial({
    color: 0xcfe4ec, transparent: true, opacity: 0.055,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const matMirror = new THREE.MeshPhongMaterial({ color: 0x9fb5c2, shininess: 140, specular: 0xffffff, emissive: 0x1a262f });
  const noseColors = { us: 0xaab2b7, de: 0x4c574a, uk: 0x53604f, su: 0x4f5c4a, jp: 0x3f4b3e, fr: 0x4d565b, cn: 0x4a5258, se: 0x4c5654 };
  const matNose = new THREE.MeshPhongMaterial({ color: noseColors[units] || 0x4c574a, shininess: 26, specular: 0x2b2d2e });

  function addBox(w, h, d, mat, px, py, pz, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, py, pz); m.rotation.set(rx, ry, rz);
    group.add(m);
    return m;
  }
  const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sd = new THREE.Vector3();
  const Y_AX = new THREE.Vector3(0, 1, 0);
  function addStrut(a, b, r, mat) {
    _sa.set(a[0], a[1], a[2]); _sb.set(b[0], b[1], b[2]);
    _sd.subVectors(_sb, _sa);
    const len = _sd.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, len, 7), mat);
    m.position.copy(_sa).addScaledVector(_sd, 0.5);
    m.quaternion.setFromUnitVectors(Y_AX, _sd.normalize());
    group.add(m);
    return m;
  }
  function addArch(halfW, bottomY, topY, zSide, zCenter, r, mat, powY = 0.58, powZ = 1.25) {
    const pts = [];
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const u = -1 + (2 * i) / n;
      const q = Math.max(0, 1 - u * u);
      pts.push(V3(u * halfW, bottomY + (topY - bottomY) * Math.pow(q, powY), zSide + (zCenter - zSide) * Math.pow(q, powZ)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, r, 6, false), mat);
    group.add(m);
    return m;
  }

  const style = spec.jet ? 'bubble' : ((spec.model && spec.model.canopy) || ({ p51d: 'bubble', p47d: 'bubble', bf109g6: 'framed', bf109u4: 'framed', fw190a8: 'framed', spitfire: 'framed', tempest: 'bubble', yak3: 'bubble', yak9t: 'bubble', a6m5: 'greenhouse', ki84: 'bubble' }[spec.id]) || 'framed');
  const bubble = style === 'bubble';

  // --- cockpit tub: instrument panel, glare shield, side consoles, firewall.
  // The panel is nearly 1:1 with its canvas on a 1280x720 screen; its top edge
  // sits low (~70% of screen height) so the windscreen shows the horizon and
  // the ground below it, and the bottom runs past the screen edge so no sky
  // can show below it. Side consoles close the lower corners.
  const panelW = 0.86, panelH = panelW * (CH / CW);
  const panelY = -0.2526, panelZ = -0.400, panelRX = 0.14;

  // side consoles / cockpit walls
  for (const s of [1, -1]) {
    addBox(0.11, 0.62, 0.80, matFrameD, s * 0.525, -0.433, -0.12);        // wall body, inner face x = 0.47
    addBox(0.085, 0.022, 0.80, matPad, s * 0.512, -0.126, -0.12);         // leather sill pad, top at y=-0.115
    addBox(0.014, 0.055, 0.76, matPad, s * 0.464, -0.160, -0.13);         // inner trim strip
    addBox(0.012, 0.15, 0.18, matFrame, s * 0.462, -0.310, -0.405);       // breaker panel on the forward wall
    for (let i = 0; i < 3; i++) {
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 8), matMetal);
      kn.rotation.z = Math.PI / 2; kn.position.set(s * 0.456, -0.270 - i * 0.04, -0.385); group.add(kn);
    }
    // canopy rail from the windscreen corner back along the sill
    addStrut([s * 0.48, -0.115, -0.46], [s * 0.447, -0.101, -0.05], 0.009, matFrameD);
  }
  // floor + firewall close any gap behind the panel and consoles
  addBox(1.30, 0.05, 1.10, matBlack, 0, -0.745, -0.05);
  addBox(1.80, 0.86, 0.05, matFrameD, 0, -0.565, -0.505);

  // glare shield / coaming: top face reads as a dark lip (rows ~485-500) between
  // the cowl hump and the panel face
  addBox(1.00, 0.030, 0.11, matBlack, 0, -0.129, -0.445);
  addBox(0.96, 0.010, 0.010, matMetalD, 0, -0.119, -0.392);

  // instrument panel (canvas texture), backing frame and side pillars
  const panelMat = new THREE.MeshBasicMaterial({ map: panelTex, toneMapped: false });
  const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), panelMat);
  panelMesh.position.set(0, panelY, panelZ);
  panelMesh.rotation.x = panelRX;
  group.add(panelMesh);
  addBox(panelW + 0.034, panelH + 0.030, 0.018, matFrameD, 0, panelY, panelZ - 0.0115, panelRX);
  const bezelEdge = new THREE.Mesh(new THREE.PlaneGeometry(panelW + 0.024, panelH + 0.022), matBlack);
  bezelEdge.position.set(0, panelY, panelZ - 0.001); bezelEdge.rotation.x = panelRX; group.add(bezelEdge);
  for (const sx of [-1, 1]) {
    addBox(0.022, panelH + 0.035, 0.045, matFrameD, sx * (panelW / 2 + 0.016), panelY - 0.004, panelZ + 0.006, panelRX);
  }

  // --- forward fuselage / nose: a low cowl hump peeks over the coaming with
  // its top near row 440, leaving the horizon visible on both sides and above
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.09, 0.88, 18, 4), matNose);
  nose.rotation.x = Math.PI / 2;
  nose.scale.set(1, 1, 0.50);
  nose.position.set(0, -0.196, -1.16);
  group.add(nose);
  // matte anti-glare panel on the top of the cowl (theta around PI = top after rotation)
  const ag = new THREE.Mesh(new THREE.CylinderGeometry(0.141, 0.117, 0.60, 18, 2, true, Math.PI - 0.8, 1.6), matBlack);
  ag.rotation.x = Math.PI / 2;
  ag.scale.set(1, 1, 0.50);
  ag.position.set(0, -0.196, -1.02);
  ag.material = matBlack.clone(); ag.material.side = THREE.DoubleSide;
  group.add(ag);
  if (!['p47d', 'fw190a8', 'a6m5'].includes(spec.id)) {
    for (const s of [1, -1]) {
      for (let i = 0; i < 6; i++) {
        const ex = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.016, 0.07), matMetalD);
        ex.position.set(s * (0.088 - i * 0.004), -0.128 - i * 0.001, -0.78 - i * 0.065);
        ex.rotation.x = -0.2; ex.rotation.y = s * 0.28;
        group.add(ex);
      }
    }
  }

  // --- canopy framing: slim windscreen arch hugging the top and screen edges,
  // plus an inner header bow on framed / greenhouse canopies
  const bowR = bubble ? 0.008 : 0.0105;
  const archCurve = (halfW, bottomY, topY, zSide, zCenter, powY = 0.55, powZ = 1.2) => {
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const u = -1 + (2 * i) / 18;
      const q = Math.max(0, 1 - u * u);
      pts.push(V3(u * halfW, bottomY + (topY - bottomY) * Math.pow(q, powY), zSide + (zCenter - zSide) * Math.pow(q, powZ)));
    }
    return new THREE.CatmullRomCurve3(pts);
  };
  const addArchBand = (a, b, mat, n = 36) => {
    const pos = []; const idx = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, pa = a.getPoint(t), pb = b.getPoint(t);
      pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; group.add(m); return m;
  };
  const outerArch = archCurve(0.48, -0.115, 0.35, -0.46, -0.58);
  addArch(0.48, -0.115, 0.35, -0.46, -0.58, bowR, matFrameD, 0.55, 1.2);
  if (style === 'framed' || style === 'greenhouse') {
    const topMid = style === 'framed' ? 0.255 : 0.245;
    const innerArch = archCurve(0.48, -0.115, topMid, -0.46, -0.52);
    addArch(0.48, -0.115, topMid, -0.46, -0.52, 0.011, matFrameD, 0.55, 1.2);
    const hdrMat = new THREE.MeshLambertMaterial({ color: shade(frameHex, 0.52), side: THREE.DoubleSide });
    addArchBand(outerArch, innerArch, hdrMat);
    if (style === 'greenhouse') addArch(0.48, -0.115, 0.152, -0.40, -0.36, 0.008, matFrameD, 0.6, 1.2);
  }
  // rear canopy bows and headrest (behind the pilot, out of the forward view)
  addArch(0.46, -0.16, 0.34, 0.275, 0.35, 0.012, matFrameD, 0.6, 1.15);
  addBox(0.86, 0.50, 0.03, matFrameD, 0, -0.12, 0.40);
  addBox(0.24, 0.22, 0.14, matPad, 0, 0.07, 0.345, 0.08);

  // --- throttle quadrant (left) and trim wheel (right)
  addBox(0.065, 0.14, 0.17, matFrame, -0.435, -0.230, -0.36, 0, 0.25, 0);
  addBox(0.03, 0.02, 0.13, matBlack, -0.415, -0.170, -0.36, 0, 0.25, 0);
  const throttleLever = new THREE.Group();
  const tArm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.115, 6), matMetal);
  tArm.position.y = 0.055;
  const tKnob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), matRubber);
  tKnob.scale.set(1, 0.8, 1); tKnob.position.y = 0.115;
  throttleLever.add(tArm, tKnob);
  throttleLever.position.set(-0.405, -0.220, -0.38);
  throttleLever.rotation.z = 0.25;
  group.add(throttleLever);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.012, 16), matMetalD);
  wheel.rotation.z = Math.PI / 2; wheel.position.set(0.445, -0.180, -0.365); group.add(wheel);
  const trimKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.022, 10), matBlack);
  trimKnob.rotation.z = Math.PI / 2; trimKnob.position.set(0.440, -0.270, -0.36); group.add(trimKnob);

  // --- reflector gunsight: compact head over the panel centre gap, glass frame
  // and reticle in front of clear sky
  const sightY = 0;
  if (spec.jet) {
    addBox(.085,.02,.07,matBlack,0,-.067,-.35);
  } else {
  addBox(0.028, 0.096, 0.100, matBlack, 0, -0.112, -0.335);
  addBox(0.052, 0.012, 0.072, matMetalD, 0, -0.152, -0.345);
  for (const s of [1, -1]) {
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 10), matMetal);
    dial.rotation.z = Math.PI / 2; dial.position.set(s * 0.017, -0.105, -0.338); group.add(dial);
  }
  }
  const glassGrp = new THREE.Group();
  glassGrp.position.set(0, 0.012, -0.375);
  glassGrp.rotation.x = -0.38;
  const gGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.125), matGlass);
  gGlass.renderOrder = 3;
  glassGrp.add(gGlass);
  // glass frame: thin side arms and top bar only
  const addLocal = (w, h, d, mat, px, py, pz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, py, pz); glassGrp.add(m); return m;
  };
  addLocal(0.005, 0.14, 0.009, matMetalD, -0.086, 0, 0);
  addLocal(0.005, 0.14, 0.009, matMetalD, 0.086, 0, 0);
  addLocal(0.176, 0.006, 0.009, matMetalD, 0, 0.068, 0);
  addLocal(0.026, 0.014, 0.02, matBlack, -0.020, -0.060, 0);
  addLocal(0.026, 0.014, 0.02, matBlack, 0.020, -0.060, 0);
  group.add(glassGrp);

  // luminous reflector reticle at optical infinity on the boresight
  const retTex = makeReticle(sightKind);
  const retMat = new THREE.MeshBasicMaterial({
    map: retTex, transparent: true, depthTest: false,
    depthWrite: false, toneMapped: false, opacity: 0.96,
  });
  const reticle = new THREE.Mesh(new THREE.PlaneGeometry(0.150, 0.150), retMat);
  reticle.position.set(0, sightY, -0.405);
  reticle.renderOrder = 60;
  reticle.frustumCulled = false;
  group.add(reticle);

  // --- rear-view mirror: small and tucked right under the windscreen bow
  if (['p51d', 'p47d', 'spitfire', 'tempest', 'yak3', 'yak9t', 'ki84'].includes(spec.id)) {
    addStrut([0, 0.346, -0.575], [0, 0.212, -0.362], 0.0045, matMetalD);
    const mirGrp = new THREE.Group();
    mirGrp.position.set(0, 0.198, -0.36);
    mirGrp.rotation.x = -0.22;
    const mh = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.019, 0.010), matMetalD);
    const mf = new THREE.Mesh(new THREE.PlaneGeometry(0.070, 0.013), matMirror);
    mf.position.z = 0.0065;
    const mf2 = new THREE.Mesh(new THREE.PlaneGeometry(0.070, 0.013), matMirror);
    mf2.rotation.y = Math.PI; mf2.position.z = -0.0065;
    mirGrp.add(mh, mf, mf2);
    group.add(mirGrp);
  }

  /* ------------------------------------------------------ update */
  let acc = 0, drawn = 0;
  let lastSt = null;
  function update(dt, st) {
    const s = st || lastSt;
    if (!s) return;
    lastSt = s;
    // animate throttle lever with actual throttle setting
    const thr = clamp(s.thr != null ? s.thr : 0.8, 0, 1);
    throttleLever.position.z = -0.33 - thr * 0.07;
    throttleLever.position.y = -0.215 - (1 - thr) * 0.010;
    acc += dt;
    if (acc >= 0.036 || !drawn) {
      acc = 0; drawn = 1;
      drawPanel(s);
    }
  }
  function markDirty() { lastSt = null; }

  // Batch the fixed cockpit shell by material (the animated throttle lever, the
  // transparent reflector glass and the reticle quad stay separate). The whole
  // cockpit lives on layer 1 so it can be drawn in its own depth pass.
  mergeByMaterial(THREE, group, { skip: [throttleLever, reticle, glassGrp] });
  group.traverse((o) => o.layers.set(1));

  return {
    group, reticle, panelTex, panelMesh,
    update, markDirty,
    drawPanel,
    sightKind,
    style,
    eye: V3(0, 0, 0),
  };
}
