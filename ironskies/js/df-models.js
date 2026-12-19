/* Iron Skies — aircraft models.
 * Airframes are lofted from rounded cross-sections: fuselages, wings, fins and
 * canopies are smooth curved skins with vertex-painted camouflage, real
 * planforms (elliptical, clipped, tapered), radial or inline noses, spinners
 * and propellers, period markings drawn on canvas decals and period paint
 * schemes. Nose is -Z, up is +Y, right is +X, origin at the centre of gravity. */

import { mergeByMaterial } from './df-batch.js';

export function createModels(THREE, jetModels = null) {
  const TAU = Math.PI * 2;
  const _col = new THREE.Color();
  const _cA = new THREE.Color();
  const _cB = new THREE.Color();

  /* ------------------------------------------------------------ materials */
  const paint = new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 28, specular: 0x2b2d2e, side: THREE.DoubleSide,
  });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x9fc0d4, transparent: true, opacity: 0.34, shininess: 110, specular: 0xcfe4f2,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x111315, side: THREE.DoubleSide });
  const exhaustMat = new THREE.MeshLambertMaterial({ color: 0x3a2b21 });
  const bladeMat = new THREE.MeshLambertMaterial({ color: 0x1c1d1e, side: THREE.DoubleSide });
  const propBlurMat = new THREE.MeshBasicMaterial({
    color: 0x202226, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false,
  });
  const decalMatCache = new Map();
  function decalMat(tex) {
    let m = decalMatCache.get(tex);
    if (!m) {
      m = new THREE.MeshLambertMaterial({
        map: tex, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      });
      decalMatCache.set(tex, m);
    }
    return m;
  }
  const flatMats = new Map();
  function flatMat(hex) {
    let m = flatMats.get(hex);
    if (!m) {
      m = new THREE.MeshPhongMaterial({ color: hex, shininess: 26, specular: 0x242424, side: THREE.DoubleSide });
      flatMats.set(hex, m);
    }
    return m;
  }
  // single-colour smooth mesh drawn with the shared vertex-colour paint material
  function paintGeo(geo, hex) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    _col.set(hex);
    for (let i = 0; i < n; i++) { cols[i * 3] = _col.r; cols[i * 3 + 1] = _col.g; cols[i * 3 + 2] = _col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  }

  /* -------------------------------------------------------- canvas decals */
  function makeTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    draw(x, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  function starPath(c, cx, cy, r, inner = 0.4) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * inner;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
  }
  function disc(c, cx, cy, r, fill) {
    c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fillStyle = fill; c.fill();
  }
  const txt = (s, color = '#ece9de', w = 512, h = 160, font = '700 104px "Arial Narrow", Arial, sans-serif') =>
    makeTex(w, h, (c) => {
      c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = font; c.fillText(s, w / 2, h / 2 + 3);
    });
  const DECAL = {
    us: () => makeTex(512, 256, (c, w, h) => {
      c.fillStyle = '#1c396a'; c.fillRect(0, 48, w, 160);
      c.fillStyle = '#e9e6dc'; c.fillRect(18, 66, w - 36, 124);
      disc(c, w / 2, h / 2, 122, '#1c396a');
      c.fillStyle = '#e9e6dc'; starPath(c, w / 2, h / 2, 116); c.fill();
    }),
    raf: (ring = true) => makeTex(256, 256, (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      if (ring) disc(c, cx, cy, 122, '#d6a92c');
      disc(c, cx, cy, 120, '#1e3f78');
      disc(c, cx, cy, 78, '#e9e5d8');
      disc(c, cx, cy, 40, '#c0392b');
    }),
    finFlash: () => makeTex(192, 256, (c, w, h) => {
      c.fillStyle = '#1e3f78'; c.fillRect(32, 0, 44, h);
      c.fillStyle = '#e9e5d8'; c.fillRect(76, 0, 40, h);
      c.fillStyle = '#c0392b'; c.fillRect(116, 0, 44, h);
    }),
    redStar: () => makeTex(256, 256, (c, w, h) => {
      c.fillStyle = '#eeeae0'; starPath(c, w / 2, h / 2, 124, 0.42); c.fill();
      c.fillStyle = '#b7291f'; starPath(c, w / 2, h / 2, 108, 0.42); c.fill();
      c.strokeStyle = '#d9a62e'; c.lineWidth = 7;
      c.beginPath(); c.arc(w / 2, h / 2, 16, 0, TAU); c.stroke();
    }),
    hinomaru: (outline = true) => makeTex(256, 256, (c, w, h) => {
      if (outline) disc(c, w / 2, h / 2, 122, '#eeeae0');
      disc(c, w / 2, h / 2, outline ? 104 : 118, '#b5271f');
    }),
    fr: () => makeTex(256, 256, (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      disc(c, cx, cy, 120, '#27407c');
      disc(c, cx, cy, 78, '#ece9de');
      disc(c, cx, cy, 40, '#c0392b');
    }),
    cn: () => makeTex(256, 256, (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      disc(c, cx, cy, 120, '#b5271f');
      c.strokeStyle = '#f1c232'; c.lineWidth = 12;
      c.beginPath(); c.arc(cx, cy, 112, 0, TAU); c.stroke();
      c.fillStyle = '#f1c232'; starPath(c, cx, cy, 74, 0.42); c.fill();
      c.fillStyle = '#f1c232'; c.fillRect(cx - 106, cy - 12, 34, 24); c.fillRect(cx + 72, cy - 12, 34, 24);
    }),
    se: () => makeTex(256, 256, (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      disc(c, cx, cy, 120, '#1c4f9c');
      c.strokeStyle = '#f1c232'; c.lineWidth = 12;
      c.beginPath(); c.arc(cx, cy, 108, 0, TAU); c.stroke();
      c.fillStyle = '#f1c232';
      for (const [ox, oy] of [[-46, 0], [46, 0], [0, 8]]) {
        c.beginPath();
        c.moveTo(cx + ox, cy + oy + 44); c.lineTo(cx + ox, cy + oy - 34);
        c.lineTo(cx + ox - 26, cy + oy - 8); c.lineTo(cx + ox - 26, cy + oy - 30);
        c.lineTo(cx + ox - 42, cy + oy - 22); c.lineTo(cx + ox - 42, cy + oy + 44);
        c.closePath(); c.fill();
        c.beginPath();
        c.moveTo(cx + ox + 18, cy + oy - 26); c.lineTo(cx + ox + 18, cy + oy + 44);
        c.lineTo(cx + ox + 2, cy + oy + 44); c.lineTo(cx + ox + 2, cy + oy - 6);
        c.closePath(); c.fill();
      }
    }),
    balken: () => makeTex(256, 256, (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      c.fillStyle = '#ecebe4';
      c.fillRect(cx - 62, cy - 116, 124, 232);
      c.fillRect(cx - 116, cy - 62, 232, 124);
      c.fillStyle = '#15181a';
      c.fillRect(cx - 38, cy - 86, 76, 172);
      c.fillRect(cx - 86, cy - 38, 172, 76);
    }),
    text: txt,
  };

  /* ---------------------------------------------------------- geometry core */
  // Rounded fuselage loft. Ring: {z, y, w, ht, hb, c (top colour), u (underside colour)}.
  function loftBody(rings, sides = 14, pow = 2.3) {
    const pos = [], col = [], idx = [];
    const ex = 2 / pow;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      _cA.set(r.c ?? 0x8f969c);
      _cB.set(r.u ?? 0x9aa4ac);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * TAU;
        const sx = Math.sin(a), cy = Math.cos(a);
        const xs = Math.sign(sx) * Math.pow(Math.abs(sx), ex);
        const ys = Math.sign(cy) * Math.pow(Math.abs(cy), ex);
        pos.push(xs * r.w * 0.5, r.y + ys * (cy >= 0 ? r.ht : r.hb), r.z);
        const t = Math.min(1, Math.max(0, (cy + 0.34) / 0.62));
        const s = t * t * (3 - 2 * t);
        _col.copy(_cB).lerp(_cA, s);
        col.push(_col.r, _col.g, _col.b);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const a = i * sides + j, b = i * sides + ((j + 1) % sides);
        const c2 = (i + 1) * sides + j, d = (i + 1) * sides + ((j + 1) % sides);
        idx.push(a, c2, b, b, c2, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Lifting surface: stations out along +X from root to tip, 8-point airfoil
  // sections, smooth normals, top/bottom paint.
  function wingSide(o, sign = 1) {
    const U = [0, 0.11, 0.25, 0.42, 0.59, 0.75, 0.88, 0.96, 1.0];
    const { halfSpan, x0 = 0.25, rootChord, taper = 0.5, p = 3.2, leZ, sweep = 0.4,
      dihedral = 0, y = 0, thick = 0.14 } = o;
    const cT = new THREE.Color(o.c ?? 0x8f969c), cU = new THREE.Color(o.u ?? 0x9aa4ac);
    const chordAt = (u) => {
      const base = rootChord * (1 - taper * u);
      return Math.max(0.04, base * Math.sqrt(Math.max(0, 1 - Math.pow(u, p))));
    };
    const prof = [
      [0.0, 0.0], [0.05, 0.34], [0.22, 0.5], [0.56, 0.33], [1.0, 0.0],
      [0.56, -0.24], [0.22, -0.4], [0.05, -0.28],
    ];
    const S = U.length, P = prof.length, pos = [], col = [], idx = [];
    for (let i = 0; i < S; i++) {
      const u = U[i];
      const xs = x0 + (halfSpan - x0) * u;
      const c = chordAt(u);
      const t = thick * c * (1 - 0.22 * u);
      const zl = leZ + sweep * xs, yy = y + dihedral * xs;
      for (let j = 0; j < P; j++) {
        const [f, th] = prof[j];
        pos.push(sign * xs, yy + th * t, zl + f * c);
        const cc = th >= 0 ? cT : cU;
        col.push(cc.r, cc.g, cc.b);
      }
    }
    for (let i = 0; i < S - 1; i++) {
      for (let k = 0; k < P; k++) {
        const j0 = k, j1 = (k + 1) % P;
        const a = i * P + j0, b = i * P + j1, c2 = (i + 1) * P + j0, d2 = (i + 1) * P + j1;
        if (sign > 0) idx.push(a, c2, b, b, c2, d2);
        else idx.push(a, b, c2, b, d2, c2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  // Modern jet lifting surfaces are built from explicit planform stations
  // [x, leZ, chord, y, thickFrac] read from real aircraft geometry: a sharp
  // straight taper to a cropped tip, cranked leading edges (LERX / strakes)
  // and razor-thin supersonic sections. A closed razor cap finishes the tip.
  function jetWingSide(o, sign = 1) {
    const src = o.stations;
    const last = src[src.length - 1];
    const st = src.concat([[last[0] + 0.03, last[1] + (o.tipSweep || 0) * 0.03, Math.max(0.08, last[2] * 0.9), last[3], 0.05]]);
    const cT = new THREE.Color(o.c ?? 0x8f969c), cU = new THREE.Color(o.u ?? 0x9aa4ac);
    const prof = [
      [0.0, 0.0], [0.05, 0.24], [0.24, 0.5], [0.58, 0.3], [1.0, 0.0],
      [0.58, -0.22], [0.24, -0.38], [0.05, -0.18],
    ];
    const S = st.length, P = prof.length, pos = [], col = [], idx = [];
    const x0 = src[0][0], x1 = Math.max(x0 + 1e-3, last[0]);
    for (let i = 0; i < S; i++) {
      const [xs, zle, chord, yy, tf] = st[i];
      const u = Math.min(1, Math.max(0, (xs - x0) / (x1 - x0)));
      const t = tf * chord * (1 - 0.18 * u);
      for (let j = 0; j < P; j++) {
        const [f, th] = prof[j];
        pos.push(sign * xs, yy + th * t, zle + f * chord);
        const cc = th >= 0 ? cT : cU;
        col.push(cc.r, cc.g, cc.b);
      }
    }
    for (let i = 0; i < S - 1; i++) {
      for (let k = 0; k < P; k++) {
        const j0 = k, j1 = (k + 1) % P;
        const a = i * P + j0, b = i * P + j1, c2 = (i + 1) * P + j0, d2 = (i + 1) * P + j1;
        if (sign > 0) idx.push(a, c2, b, b, c2, d2);
        else idx.push(a, b, c2, b, d2, c2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  // Sample a station-planformed wing at |x| → { le, chord, y } (for decals).
  function stationAt(stations, x) {
    const ax = Math.abs(x);
    if (ax <= stations[0][0]) return { le: stations[0][1], chord: stations[0][2], y: stations[0][3] };
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i], b = stations[i + 1];
      if (ax <= b[0]) {
        const k = (ax - a[0]) / Math.max(1e-4, b[0] - a[0]);
        return { le: a[1] + (b[1] - a[1]) * k, chord: a[2] + (b[2] - a[2]) * k, y: a[3] + (b[3] - a[3]) * k };
      }
    }
    const z = stations[stations.length - 1];
    return { le: z[1], chord: z[2], y: z[3] };
  }
  function chordOf(w, x) {
    const u = Math.min(1, Math.max(0, (Math.abs(x) - w.x0) / (w.halfSpan - w.x0)));
    return Math.max(0.05, w.rootChord * (1 - (w.taper ?? 0.5) * u) * Math.sqrt(Math.max(0, 1 - Math.pow(u, w.p || 3.2))));
  }
  function leOf(w, x) { return w.leZ + (w.sweep || 0.4) * Math.abs(x); }
  function yOf(w, x) { return (w.y || 0) + (w.dihedral || 0) * Math.abs(x); }

  /* ----------------------------------------------------------- canopy */
  function makeCanopy(parent, cfg, frameColor) {
    const { z0, z1, yb, w, h, style = 'bubble' } = cfg;
    const rings = [];
    const N = 10;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const envH = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.5);
      const envW = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.3);
      const wid = w * (0.5 + 0.5 * envW);
      const hei = h * envH + 0.012;
      rings.push({ z: z0 + (z1 - z0) * t, y: yb, w: Math.max(0.05, wid), ht: Math.max(0.015, hei), hb: 0.04, c: 0xffffff, u: 0xffffff });
    }
    const gm = new THREE.Mesh(loftBody(rings, 14, 2.0), glass);
    gm.renderOrder = 2;
    parent.add(gm);

    const fmat = flatMat(frameColor);
    const hoops = style === 'bubble' ? [0.0, 0.985] : style === 'tandem'
      ? [0.0, 0.44, 0.985] : style === 'greenhouse'
      ? [0.0, 0.165, 0.33, 0.5, 0.665, 0.83, 0.985] : [0.0, 0.33, 0.66, 0.985];
    for (const ht of hoops) {
      const envH = Math.pow(Math.max(0, Math.sin(Math.PI * ht)), 0.5);
      const envW = Math.pow(Math.max(0, Math.sin(Math.PI * ht)), 0.3);
      const wid = w * (0.5 + 0.5 * envW) * 0.5 + 0.01;
      const hei = h * envH + 0.014;
      const z = z0 + (z1 - z0) * ht;
      // upper arch
      const gT = new THREE.TorusGeometry(1, 0.05, 5, 20, Math.PI);
      gT.scale(wid, hei, 1);
      const top = new THREE.Mesh(gT, fmat);
      top.position.set(0, yb, z);
      parent.add(top);
      // sill rail under the glass line
      const gB = new THREE.TorusGeometry(1, 0.04, 5, 16, Math.PI);
      gB.scale(wid, 0.07, 1);
      const sill = new THREE.Mesh(gB, fmat);
      sill.rotation.z = Math.PI;
      sill.position.set(0, yb, z);
      parent.add(sill);
    }
    // sill rails + windscreen centre post for framed canopies
    for (const s of [1, -1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, z1 - z0), fmat);
      rail.position.set(s * w * 0.48, yb + 0.01, (z0 + z1) / 2);
      parent.add(rail);
    }
    if (style !== 'bubble' || cfg.post) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.028, h * 0.7, 0.03), fmat);
      post.position.set(0, yb + h * 0.38, z0 + 0.07);
      post.rotation.x = -0.45;
      parent.add(post);
    }
  }

  /* --------------------------------------------------------- propeller */
  function makeProp(cfg) {
    const { r = 0.28, len = 0.55, blades = 4, radius = 1.6, bladeW = 0.3, color = 0x3d443a, tip = 0xd8b23a } = cfg;
    const grp = new THREE.Group();
    const prof = [
      new THREE.Vector2(0.001, 0.5), new THREE.Vector2(0.4, 0.37), new THREE.Vector2(0.72, 0.14),
      new THREE.Vector2(0.93, -0.18), new THREE.Vector2(1.0, -0.5),
    ];
    const spGeo = new THREE.LatheGeometry(prof, 14);
    spGeo.scale(r, len, r);
    spGeo.rotateX(-Math.PI / 2);
    const spinner = new THREE.Mesh(spGeo, flatMat(color));
    spinner.position.z = -len / 2;
    grp.add(spinner);

    const sh = new THREE.Shape();
    const r0 = 0.26, bw = bladeW;
    sh.moveTo(r0, -bw * 0.2);
    sh.lineTo(radius * 0.5, -bw * 0.34);
    sh.quadraticCurveTo(radius * 0.9, -bw * 0.35, radius, -bw * 0.1);
    sh.quadraticCurveTo(radius * 1.02, bw * 0.14, radius * 0.9, bw * 0.22);
    sh.lineTo(radius * 0.5, bw * 0.27);
    sh.lineTo(r0, bw * 0.22);
    sh.closePath();
    const bGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.034, bevelEnabled: false, curveSegments: 5 });
    bGeo.translate(0, 0, -0.017);
    for (let i = 0; i < blades; i++) {
      const holder = new THREE.Group();
      holder.rotation.z = (i / blades) * TAU + 0.3;
      const b = new THREE.Mesh(bGeo, bladeMat);
      b.rotation.y = 0.52;
      holder.add(b);
      grp.add(holder);
    }
    const blur = new THREE.Mesh(new THREE.RingGeometry(r * 0.95, radius - 0.02, 40, 1), propBlurMat);
    blur.position.z = -0.03;
    grp.add(blur);
    grp.userData.blur = blur;
    return grp;
  }

  /* ------------------------------------------------------------- decals */
  const X_AX = new THREE.Vector3(1, 0, 0), Y_AX = new THREE.Vector3(0, 1, 0), Z_AX = new THREE.Vector3(0, 0, 1);
  function wingQuat(top, sign, dih) {
    const qx = new THREE.Quaternion().setFromAxisAngle(X_AX, top ? -Math.PI / 2 : Math.PI / 2);
    const qz = new THREE.Quaternion().setFromAxisAngle(Z_AX, sign * dih);
    return qz.multiply(qx);
  }
  function sideQuat(sign, tilt = 0) {
    const qy = new THREE.Quaternion().setFromAxisAngle(Y_AX, sign * Math.PI / 2);
    if (tilt) { const qz = new THREE.Quaternion().setFromAxisAngle(Z_AX, tilt); return qy.multiply(qz); }
    return qy;
  }

  /* ------------------------------------------------------------ builder */
  function build(cfg) {
    const g = new THREE.Group();
    const L = cfg.L, half = L / 2;
    const zOf = (t) => -half + t * L;
    const sides = cfg.sides || 14;
    const rings = cfg.body.map((r) => ({
      z: zOf(r[0]), y: r[1], w: r[2], ht: r[3], hb: r[4], c: r[5] ?? cfg.top, u: r[6] ?? cfg.under,
    }));
    g.add(new THREE.Mesh(loftBody(rings, sides, cfg.pow || 2.3), paint));

    // crisp painted bands: duplicate rings at the seams
    const dimsAt = (t) => {
      const b = cfg.body;
      for (let i = 0; i < b.length - 1; i++) {
        if (t >= b[i][0] && t <= b[i + 1][0]) {
          const k = (t - b[i][0]) / (b[i + 1][0] - b[i][0]);
          return [1, 2, 3, 4].map((q) => b[i][q] + (b[i + 1][q] - b[i][q]) * k);
        }
      }
      return [0, 0, 0, 0];
    };
    for (const b of cfg.bands || []) {
      const [t0, t1, cTop, cUnder, grow = 0.02] = b;
      const A = dimsAt(t0), B = dimsAt(t1);
      const mk = (t, d) => ({ z: zOf(t), y: d[0], w: d[1] + grow, ht: d[2] + grow, hb: d[3] + grow, c: cTop, u: cUnder ?? cTop });
      g.add(new THREE.Mesh(loftBody([mk(t0, A), mk(t0, A), mk(t1, B), mk(t1, B)], sides, cfg.pow || 2.3), paint));
    }

    // pods: scoops, radiators, keels
    for (const p of cfg.pods || []) {
      g.add(new THREE.Mesh(loftBody(p.rings.map((r) => ({
        z: r[0], y: r[1], w: r[2], ht: r[3], hb: r[4], c: r[5] ?? cfg.top, u: r[6] ?? cfg.under,
      })), 12, 2.7), paint));
      if (p.intake) {
        const [x, y, z, rx, ry, box] = p.intake;
        if (box) {
          // boxy supersonic intake aperture (caret / rectangular ducts)
          const m = new THREE.Mesh(new THREE.BoxGeometry(rx * 2, ry * 2, 0.1), darkMat);
          m.position.set(x, y, z - 0.02);
          if (p.intakeYaw) m.rotation.y = p.intakeYaw;
          g.add(m);
        } else {
          const m = new THREE.Mesh(new THREE.CircleGeometry(1, 14), darkMat);
          m.scale.set(rx, ry, 1);
          m.position.set(x, y, z - 0.015);
          m.rotation.y = Math.PI;
          g.add(m);
        }
      }
    }

    // wings, LERX / chines, tailplanes, fin(s), canards, ventral fins
    const anyWing = (spec, sign) => (spec.stations ? jetWingSide(spec, sign) : wingSide(spec, sign));
    for (const s of [1, -1]) g.add(new THREE.Mesh(anyWing(cfg.wing, s), paint));
    if (cfg.hstab) {
      const hs = cfg.hstab.stations ? cfg.hstab : { x0: 0.04, dihedral: 0, ...cfg.hstab };
      for (const s of [1, -1]) g.add(new THREE.Mesh(anyWing(hs, s), paint));
    }
    if (cfg.lerx) {
      // blended leading-edge root extensions: thin shelves hugging the fuselage
      for (const s of [1, -1]) g.add(new THREE.Mesh(jetWingSide(cfg.lerx, s), paint));
    }
    const mkWing = (fc) => {
      if (fc.stations) {
        const st = fc.stations.map(([x, le, c, y, th]) => [x, le - (fc.leZ || 0), c, y, th]);
        const geo = jetWingSide({ ...fc, stations: st }, 1);
        geo.rotateZ(Math.PI / 2);
        const m = new THREE.Mesh(geo, paint);
        m.position.set(0, fc.yBase, fc.leZ || 0);
        return m;
      }
      const geo = wingSide({ ...fc, x0: 0.01, dihedral: 0, sweep: fc.sweep || 0.5, thick: fc.thick || 0.1, leZ: 0 }, 1);
      geo.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(geo, paint);
      m.position.set(0, fc.yBase, fc.leZ);
      return m;
    };
    if (cfg.twinTail) {
      for (const s of [1, -1]) {
        const m = mkWing(cfg.fin);
        m.position.x = s * (cfg.twinTail.x || 0.9);
        m.rotation.z = -s * (cfg.twinTail.cant ?? 0.14);
        g.add(m);
      }
    } else if (cfg.fin) {
      g.add(mkWing(cfg.fin));
      if (cfg.fin2) g.add(mkWing(cfg.fin2));
    }
    if (cfg.ventral) {
      for (const s of [1, -1]) {
        const fc = cfg.ventral;
        const st = fc.stations.map(([x, le, c, y, th]) => [x, le - (fc.leZ || 0), c, y, th]);
        const geo = jetWingSide({ ...fc, stations: st }, 1);
        geo.rotateZ(-Math.PI / 2);
        const m = new THREE.Mesh(geo, paint);
        m.position.set(s * (fc.x || 1.2), fc.yBase || -0.4, fc.leZ || 0);
        m.rotation.z = s * (fc.cant ?? 0.2);
        g.add(m);
      }
    }
    if (cfg.canards) {
      for (const s of [1, -1]) g.add(new THREE.Mesh(jetWingSide(cfg.canards, s), paint));
    }

    // canopy
    makeCanopy(g, cfg.canopy, cfg.frameColor ?? 0x2c3530);
    if (cfg.headrest) {
      const hr = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.22), flatMat(cfg.frameColor ?? 0x2c3530));
      hr.position.set(0, cfg.headrest[0], cfg.headrest[1]);
      g.add(hr);
    }

    // nose
    const noseZ = zOf(cfg.body[0][0]);
    const propCfg = cfg.prop || {};
    const jetCfg = cfg.jetModel || null;
    if (cfg.jet) {
      // jet nose: painted radome cap, optional pitot probe / IRST ball
      if (jetCfg) {
        const r0 = cfg.body[0];
        if (jetCfg.pitot) {
          const pr = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, jetCfg.pitot, 8), flatMat(0x9aa1a5));
          pr.rotation.x = Math.PI / 2;
          pr.position.set(0, r0[1], noseZ - jetCfg.pitot * 0.42);
          g.add(pr);
        }
        if (jetCfg.irst) {
          const irst = new THREE.Mesh(new THREE.SphereGeometry(jetCfg.irst, 10, 8), glass);
          irst.position.set(0, r0[1] + 0.12, noseZ + 1.3);
          g.add(irst);
        }
        if (jetCfg.probe) {
          for (const s of [1, -1]) {
            const pb = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.9, 6), flatMat(0x30363a));
            pb.rotation.x = Math.PI / 2;
            pb.position.set(s * jetCfg.probe, r0[1] + 0.42, noseZ + 2.0);
            g.add(pb);
          }
        }
      }
    } else if (cfg.radial) {
      // cowl opening: plug the open front ring with a dark engine face
      const r0 = cfg.body[0];
      const face = new THREE.Mesh(new THREE.CircleGeometry(1, 18), darkMat);
      face.scale.set(r0[2] * 0.5 - 0.02, (r0[3] + r0[4]) * 0.5 - 0.02, 1);
      face.position.set(0, r0[1], zOf(r0[0]) + 0.02);
      face.rotation.y = Math.PI;
      g.add(face);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 22), flatMat(cfg.radial.lip ?? r0[5]));
      lip.scale.set(r0[2] * 0.5, (r0[3] + r0[4]) * 0.5, 1);
      lip.position.set(0, r0[1], zOf(r0[0]) - 0.005);
      g.add(lip);
      // cooling gills ring behind the cowl lip
      if (cfg.radial.gill !== false) {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          const gill = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.3), darkMat);
          const rr = r0[2] * 0.5 + 0.025;
          gill.position.set(Math.sin(a) * rr, r0[1] + Math.cos(a) * rr * 0.92, zOf(r0[0]) + 0.38);
          gill.rotation.z = -a;
          g.add(gill);
        }
      }
      const prop = makeProp(propCfg);
      prop.position.set(0, propCfg.y || 0, noseZ - 0.05);
      g.add(prop);
      g.userData.prop = prop;
    } else {
      const prop = makeProp(propCfg);
      prop.position.set(0, propCfg.y || 0, noseZ + 0.06);
      g.add(prop);
      g.userData.prop = prop;
      // dark cap behind the spinner base
      const hub = new THREE.Mesh(new THREE.CircleGeometry(1, 12), darkMat);
      hub.scale.set(cfg.body[0][2] * 0.55, cfg.body[0][3] * 0.6, 1);
      hub.position.set(0, (propCfg.y || 0), noseZ + 0.02);
      g.add(hub);
      if (cfg.barrel) {
        const zTip = noseZ + 0.06 - propCfg.len - cfg.barrel + 0.3;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, cfg.barrel, 10), exhaustMat);
        b.rotation.x = Math.PI / 2;
        b.position.set(0, propCfg.y || 0, zTip + cfg.barrel / 2);
        g.add(b);
        const mz = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.14, 10), darkMat);
        mz.rotation.x = Math.PI / 2;
        mz.position.set(0, propCfg.y || 0, zTip + 0.04);
        g.add(mz);
      }
    }

    // jet exhaust nozzles + afterburner plumes (hidden until AB is lit)
    if (cfg.nozzles && cfg.nozzles.length) {
      const abGroup = new THREE.Group();
      abGroup.name = 'ab';
      const flameMat = new THREE.MeshBasicMaterial({
        color: 0x6fc4ff, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffe0b0, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      for (const n of cfg.nozzles) {
        if (n.rect) {
          // 2D thrust-vectoring slot nozzle (F-22): slab shroud, slot lip, flat plume
          const w = n.r * 1.9, h = n.r * 0.95;
          const sh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.05), flatMat(0x2d3236));
          sh.position.set(n.x, n.y, n.z + 0.02);
          g.add(sh);
          const lip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.08, 0.14), flatMat(0x4a5156));
          lip.position.set(n.x, n.y, n.z + 0.52);
          g.add(lip);
          const inner = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, h * 0.7, 0.06), darkMat);
          inner.position.set(n.x, n.y, n.z + 0.545);
          g.add(inner);
          const fl = new THREE.Mesh(new THREE.ConeGeometry(n.r * 1.02, 3.0, 10, 1, true), flameMat);
          fl.rotation.x = Math.PI / 2;
          fl.scale.set(2.1, 1, 0.46);
          fl.position.set(n.x, n.y, n.z + 0.5 + 1.45);
          abGroup.add(fl);
          const co = new THREE.Mesh(new THREE.ConeGeometry(n.r * 0.55, 1.7, 8, 1, true), coreMat);
          co.rotation.x = Math.PI / 2;
          co.scale.set(2.0, 1, 0.4);
          co.position.set(n.x, n.y, n.z + 0.5 + 0.82);
          abGroup.add(co);
          continue;
        }
        const sh = new THREE.Mesh(new THREE.CylinderGeometry(n.r * 0.78, n.r, 0.9, 14, 1, true), flatMat(0x2d3236));
        sh.rotation.x = Math.PI / 2;
        sh.position.set(n.x, n.y, n.z);
        g.add(sh);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(n.r * 0.93, 0.06, 6, 16), flatMat(0x4a5156));
        ring.position.set(n.x, n.y, n.z + 0.44);
        g.add(ring);
        const inner = new THREE.Mesh(new THREE.CircleGeometry(n.r * 0.8, 14), darkMat);
        inner.position.set(n.x, n.y, n.z + 0.36);
        g.add(inner);
        const fl = new THREE.Mesh(new THREE.ConeGeometry(n.r * 0.76, 2.8, 12, 1, true), flameMat);
        fl.rotation.x = Math.PI / 2;
        fl.position.set(n.x, n.y, n.z + 0.4 + 1.4);
        abGroup.add(fl);
        const co = new THREE.Mesh(new THREE.ConeGeometry(n.r * 0.4, 1.6, 10, 1, true), coreMat);
        co.rotation.x = Math.PI / 2;
        co.position.set(n.x, n.y, n.z + 0.4 + 0.8);
        abGroup.add(co);
      }
      abGroup.visible = false;
      g.add(abGroup);
      g.userData.ab = abGroup;
    }

    // exhaust stacks
    if (cfg.exhaust) {
      const ex = cfg.exhaust;
      for (const s of [1, -1]) {
        for (let i = 0; i < ex.n; i++) {
          const t = ex.t0 + (ex.t1 - ex.t0) * (i / (ex.n - 1));
          const stub = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.058, 0.17), exhaustMat);
          stub.position.set(s * ex.x, ex.y + i * 0.02, zOf(t));
          stub.rotation.x = -0.3;
          stub.rotation.y = s * 0.3;
          g.add(stub);
        }
      }
    }
    if (cfg.mast) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.58, 0.1), flatMat(cfg.frameColor ?? 0x2c3530));
      m.position.set(0, cfg.mast[0], zOf(cfg.mast[1]));
      m.rotation.x = 0.22;
      g.add(m);
    }
    if (cfg.antenna) {
      const pts = [new THREE.Vector3(0, cfg.mast[0] + 0.28, zOf(cfg.mast[1]) + 0.1), new THREE.Vector3(0, cfg.fin.yBase + (cfg.fin.halfSpan || 1.5) * 0.86, cfg.fin.leZ + 0.35)];
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2a2c2c, transparent: true, opacity: 0.65 }));
      g.add(ln);
    }

    // extra smooth parts (radiators, oil coolers, pylons)
    for (const e of cfg.extras || []) {
      const m = new THREE.Mesh(paintGeo(e.geo, e.color), paint);
      if (e.pos) m.position.set(e.pos[0], e.pos[1], e.pos[2]);
      if (e.scale) m.scale.set(e.scale[0], e.scale[1], e.scale[2]);
      if (e.rot) m.rotation.set(e.rot[0], e.rot[1], e.rot[2]);
      g.add(m);
    }

    // markings
    const dec = cfg.decals || {};
    const wcfg = cfg.wing;
    const addDecal = (tex, w, h, pos, quat) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), decalMat(tex));
      m.position.copy(pos);
      if (quat) m.quaternion.copy(quat);
      g.add(m);
    };
    const sideW = (t) => {
      const b = cfg.body;
      for (let i = 0; i < b.length - 1; i++) {
        if (t >= b[i][0] && t <= b[i + 1][0]) {
          const k = (t - b[i][0]) / (b[i + 1][0] - b[i][0]);
          return { y: b[i][1] + (b[i + 1][1] - b[i][1]) * k, w: (b[i][2] + (b[i + 1][2] - b[i][2]) * k) * 0.5 };
        }
      }
      return { y: 0, w: 0.3 };
    };
    for (const wd of dec.wing || []) {
      const c = wcfg.stations ? stationAt(wcfg.stations, wd.x).chord : chordOf(wcfg, wd.x);
      const z = (wcfg.stations ? stationAt(wcfg.stations, wd.x).le : leOf(wcfg, wd.x)) + c * (wd.dz ?? 0.48);
      const top = wd.top !== false;
      const baseY = wcfg.stations ? stationAt(wcfg.stations, wd.x).y : yOf(wcfg, wd.x);
      const yy = baseY + (top ? 0.05 : -0.05);
      addDecal(wd.tex, wd.w, wd.h, new THREE.Vector3(wd.x, yy, z), wingQuat(top, wd.x >= 0 ? 1 : -1, (wcfg.dihedral || 0) + (wd.roll || 0)));
    }
    for (const fd of dec.side || []) {
      const sw = sideW(fd.t);
      const y = fd.y ?? sw.y;
      for (const s of (fd.side ? [fd.side] : [1, -1])) {
        addDecal(fd.tex, fd.w, fd.h, new THREE.Vector3(s * (sw.w + (fd.off || 0.035)), y, zOf(fd.t)), sideQuat(s));
      }
    }
    for (const td of dec.tail || []) {
      for (const s of [1, -1]) {
        const fx = cfg.twinTail ? (cfg.twinTail.x || 0.9) + (cfg.fin.thick || 0.09) * 0.6 + 0.03 : (cfg.fin.thick || 0.1) * 0.55 + 0.03;
        addDecal(td.tex, td.w, td.h, new THREE.Vector3(s * fx, td.y, td.z), sideQuat(s));
      }
    }
    if (dec.finFlash) {
      const f = dec.finFlash;
      for (const s of [1, -1]) {
        addDecal(f.tex, f.w, f.h, new THREE.Vector3(s * ((cfg.fin.thick || 0.1) * 0.55 + 0.035), f.y, f.z), sideQuat(s));
      }
    }

    // cockpit eye point in airframe coordinates (for the first-person camera)
    const cn = cfg.canopy;
    g.userData.eye = [0, cn.yb + cn.h * 0.5, (cn.z0 + cn.z1) * 0.5 - (cn.z1 - cn.z0) * 0.08];
    g.userData.cfg = cfg;
    // collapse the many opaque airframe parts into one mesh per material
    // (rawBuild keeps the unbatched hierarchy for geometry equivalence checks)
    if (!rawBuild && (g.userData.prop || g.userData.ab || cfg.jet)) {
      mergeByMaterial(THREE, g, { skip: [g.userData.prop, g.userData.ab].filter(Boolean) });
    }
    return g;
  }

  /* ============================================================ paint sets */
  const US_METAL = 0xb9bfc4, US_UNDER = 0xa4adb3;
  const DE_A = 0x58614f, DE_B = 0x4b5554, DE_UNDER = 0x9fb1bd, DE_YELLOW = 0xdfb02e;
  const UK_A = 0x5c6957, UK_B = 0x78838b, UK_UNDER = 0x9fb1bd, UK_SKY = 0xd4d2b6;
  const SU_A = 0x525f49, SU_B = 0x66694f, SU_UNDER = 0x88a4b8, SU_RED = 0xb13129;
  const JP_A = 0x404c3c, JP_B = 0x374234, JP_UNDER = 0xa6ad9e, JP_COWL = 0x1e2630;

  /* ================================================================ P-51D */
  function p51() {
    const cfg = {
      L: 9.83, top: US_METAL, under: US_UNDER,
      body: [
        [0.035, -0.06, 0.2, 0.13, 0.13], [0.075, -0.02, 0.46, 0.36, 0.36, 0xa9b0b6],
        [0.16, 0.02, 0.66, 0.56, 0.54, 0xb4bbc1], [0.27, 0.05, 0.76, 0.68, 0.64, 0x454d41],
        [0.37, 0.06, 0.8, 0.76, 0.74, 0x454d41], [0.46, 0.06, 0.82, 0.82, 0.84, 0xb7bdc2],
        [0.54, 0.05, 0.8, 0.8, 0.86, 0xb7bdc2], [0.62, 0.05, 0.74, 0.72, 0.7, 0xb2b9bf],
        [0.72, 0.05, 0.62, 0.58, 0.54, 0xbfc5ca], [0.82, 0.07, 0.45, 0.42, 0.36, 0xb4bbc1],
        [0.92, 0.1, 0.26, 0.3, 0.22, 0xb7bdc2], [1.0, 0.14, 0.06, 0.1, 0.05],
      ],
      bands: [
        [0.036, 0.078, 0x2a2d30, 0x2a2d30, 0.025],
        [0.652, 0.674, 0xe9e7df, 0xe9e7df], [0.674, 0.696, 0x1b1d1f, 0x1b1d1f],
        [0.696, 0.718, 0xe9e7df, 0xe9e7df], [0.718, 0.74, 0x1b1d1f, 0x1b1d1f],
        [0.74, 0.762, 0xe9e7df, 0xe9e7df], [0.762, 0.784, 0x1b1d1f, 0x1b1d1f],
      ],
      pods: [{
        intake: [0, -0.58, -1.03, 0.24, 0.12],
        rings: [[-1.02, -0.5, 0.4, 0.08, 0.18], [-0.86, -0.55, 0.6, 0.26, 0.34], [-0.4, -0.56, 0.64, 0.34, 0.38],
          [0.42, -0.56, 0.64, 0.36, 0.34], [0.82, -0.54, 0.48, 0.24, 0.2], [0.98, -0.5, 0.2, 0.08, 0.06]],
      }],
      wing: { halfSpan: 5.64, x0: 0.2, rootChord: 2.6, taper: 0.56, p: 3.4, leZ: -1.5, sweep: 0.95, dihedral: 0.085, y: -0.26, thick: 0.135, c: US_METAL, u: US_UNDER },
      hstab: { halfSpan: 2.1, x0: 0.1, rootChord: 1.15, taper: 0.46, p: 3.0, leZ: 3.6, sweep: 0.3, y: 0.22, thick: 0.1, c: US_METAL, u: US_UNDER },
      fin: { halfSpan: 1.92, rootChord: 1.7, taper: 0.44, p: 3.1, leZ: 2.74, sweep: 0.7, yBase: 0.45, thick: 0.1, c: US_METAL, u: US_METAL },
      canopy: { z0: -1.02, z1: 1.24, yb: 0.8, w: 0.66, h: 0.52, style: 'bubble' },
      prop: { r: 0.32, len: 0.66, blades: 4, radius: 1.7, bladeW: 0.29, color: 0x2c3034, tip: 0xd9b23a },
      exhaust: { n: 6, t0: 0.16, t1: 0.265, x: 0.345, y: 0.13 },
      mast: [1.18, 0.5], antenna: true, frameColor: 0x545e4f,
    };
    cfg.decals = {
      wing: [
        { tex: DECAL.us(), x: -3.55, w: 1.85, h: 0.95, top: true },
        { tex: DECAL.us(), x: 3.55, w: 1.85, h: 0.95, top: false },
      ],
      side: [
        { tex: DECAL.us(), t: 0.82, y: 0.16, w: 0.9, h: 0.45 },
        { tex: txt('414926', '#1c1e21', 512, 128, '700 88px "Arial Narrow", Arial, sans-serif'), t: 0.955, y: 0.3, w: 0.95, h: 0.22 },
      ],
      tail: [{ tex: txt('HO\u00b7M', '#ece9de'), y: 1.32, z: 3.62, w: 1.15, h: 0.34 }],
    };
    return build(cfg);
  }

  /* ================================================================ P-47D */
  function p47() {
    const cfg = {
      L: 11.02, top: US_METAL, under: US_UNDER, sides: 16,
      body: [
        [0.035, 0.0, 0.34, 0.33, 0.33, US_METAL], [0.06, 0.0, 0.86, 0.8, 0.8, 0xa62f29],
        [0.15, 0.0, 1.08, 0.96, 0.96, 0x9c2c26], [0.27, 0.04, 1.1, 1.04, 1.02, 0xb4bbc1],
        [0.39, 0.08, 1.04, 1.0, 1.04, 0xbcc2c7], [0.5, 0.08, 0.98, 0.94, 0.96, 0x3e463c],
        [0.6, 0.08, 0.88, 0.84, 0.82, 0xb7bdc2], [0.7, 0.09, 0.76, 0.7, 0.64, 0xb2b9bf],
        [0.8, 0.11, 0.6, 0.56, 0.46, 0xbcc2c7], [0.9, 0.13, 0.4, 0.42, 0.3, 0xb4bbc1],
        [1.0, 0.17, 0.1, 0.15, 0.07],
      ],
      bands: [
        [0.595, 0.618, 0xe9e7df, 0xe9e7df], [0.618, 0.641, 0x1b1d1f, 0x1b1d1f],
        [0.641, 0.664, 0xe9e7df, 0xe9e7df], [0.664, 0.687, 0x1b1d1f, 0x1b1d1f],
        [0.687, 0.71, 0xe9e7df, 0xe9e7df], [0.71, 0.733, 0x1b1d1f, 0x1b1d1f],
      ],
      pods: [{ rings: [[4.0, -0.44, 0.24, 0.05, 0.12], [4.4, -0.4, 0.36, 0.16, 0.24], [4.88, -0.3, 0.26, 0.2, 0.16], [5.16, -0.12, 0.1, 0.1, 0.08]] }],
      radial: { lip: 0xa62f29 },
      wing: { halfSpan: 6.21, x0: 0.35, rootChord: 2.95, taper: 0.46, p: 2.6, leZ: -1.62, sweep: 0.85, dihedral: 0.1, y: -0.34, thick: 0.15, c: US_METAL, u: US_UNDER },
      hstab: { halfSpan: 2.45, x0: 0.15, rootChord: 1.45, taper: 0.46, p: 2.8, leZ: 4.15, sweep: 0.4, y: 0.26, thick: 0.11, c: US_METAL, u: US_UNDER },
      fin: { halfSpan: 2.38, rootChord: 2.1, taper: 0.42, p: 2.8, leZ: 3.05, sweep: 0.82, yBase: 0.5, thick: 0.12, c: US_METAL, u: US_METAL },
      canopy: { z0: -0.95, z1: 1.42, yb: 0.94, w: 0.74, h: 0.6, style: 'bubble' },
      prop: { r: 0.36, len: 0.66, blades: 4, radius: 1.85, bladeW: 0.34, color: 0x2e3134, tip: 0xd9b23a },
      mast: [1.42, 0.42], antenna: true, frameColor: 0x4c5648,
    };
    cfg.decals = {
      wing: [
        { tex: DECAL.us(), x: -4.1, w: 2.25, h: 1.1, top: true },
        { tex: DECAL.us(), x: 4.1, w: 2.25, h: 1.1, top: false },
      ],
      side: [
        { tex: DECAL.us(), t: 0.79, y: 0.18, w: 0.9, h: 0.45 },
        { tex: txt('226729', '#1c1e21', 512, 128, '700 84px "Arial Narrow", Arial, sans-serif'), t: 0.96, y: 0.34, w: 1.0, h: 0.22 },
      ],
      tail: [{ tex: txt('CH\u00b7P', '#ece9de'), y: 1.62, z: 4.15, w: 1.3, h: 0.36 }],
    };
    return build(cfg);
  }

  /* ================================================================ Bf 109 */
  function bf109(variant) {
    const u4 = variant === 'u4';
    const cfg = {
      L: 8.94, top: DE_A, under: DE_UNDER,
      body: [
        [0.03, -0.04, 0.18, 0.16, 0.16], [0.085, -0.02, 0.46, 0.44, 0.46],
        [0.17, 0.0, 0.62, 0.6, 0.62], [0.28, 0.02, 0.7, 0.72, 0.68, DE_B],
        [0.4, 0.03, 0.72, 0.82, 0.72, DE_A], [0.52, 0.03, 0.7, 0.8, 0.72, DE_B],
        [0.64, 0.04, 0.58, 0.62, 0.56, DE_A], [0.76, 0.06, 0.42, 0.44, 0.38, DE_B],
        [0.88, 0.09, 0.26, 0.3, 0.22, DE_A], [1.0, 0.14, 0.05, 0.1, 0.05],
      ],
      bands: u4
        ? [[0.44, 0.458, 0xe4e1d6, 0x9fb1bd, 0.022]]
        : [[0.078, 0.165, DE_YELLOW, DE_YELLOW, 0.04], [0.165, 0.172, DE_A, DE_UNDER, 0.03]],
      wing: { halfSpan: 4.96, x0: 0.16, rootChord: 2.1, taper: 0.5, p: 3.8, leZ: -1.18, sweep: 0.55, dihedral: 0.105, y: -0.22, thick: 0.13, c: DE_A, u: DE_UNDER },
      hstab: { halfSpan: 1.55, x0: 0.08, rootChord: 0.95, taper: 0.45, p: 2.6, leZ: 3.3, sweep: 0.25, y: 0.2, thick: 0.1, c: DE_A, u: DE_UNDER },
      fin: { halfSpan: 1.64, rootChord: 1.44, taper: 0.42, p: 2.6, leZ: 2.62, sweep: 0.48, yBase: 0.34, thick: 0.1, c: DE_A, u: DE_A },
      fin2: { halfSpan: 1.42, rootChord: 0.56, taper: 0.25, p: 2.4, leZ: 3.34, sweep: 0.08, yBase: 0.4, thick: 0.125, c: DE_YELLOW, u: DE_YELLOW },
      canopy: { z0: -0.92, z1: 0.92, yb: 0.74, w: 0.58, h: 0.44, style: 'framed' },
      headrest: [0.95, 1.02], frameColor: 0x384137,
      prop: { r: 0.33, len: 0.76, blades: 3, radius: 1.5, bladeW: 0.3, color: u4 ? 0xdfb02e : 0x2b3a2d, tip: 0xdfb02e },
      exhaust: { n: 6, t0: 0.14, t1: 0.255, x: 0.31, y: 0.14 },
      mast: [1.1, 0.52], antenna: true,
      extras: [
        { geo: new THREE.SphereGeometry(1, 10, 8), color: DE_UNDER, pos: [1.55, -0.33, 0.42], scale: [0.43, 0.11, 0.58] },
        { geo: new THREE.SphereGeometry(1, 10, 8), color: DE_UNDER, pos: [-1.55, -0.33, 0.42], scale: [0.43, 0.11, 0.58] },
        { geo: new THREE.SphereGeometry(1, 10, 8), color: 0x3d4741, pos: [0, -0.45, -2.6], scale: [0.2, 0.15, 0.5] },
      ],
    };
    const cross = DECAL.balken();
    const num = u4 ? 'U4' : '4';
    cfg.decals = {
      wing: [
        { tex: cross, x: -2.85, w: 1.32, h: 1.32, top: true }, { tex: cross, x: 2.85, w: 1.32, h: 1.32, top: true },
        { tex: cross, x: 2.85, w: 1.32, h: 1.32, top: false }, { tex: cross, x: -2.85, w: 1.32, h: 1.32, top: false },
      ],
      side: [
        { tex: cross, t: 0.6, y: 0.14, w: 0.6, h: 0.6 },
        { tex: txt(num, '#181b1c', 200, 220, '700 190px "Arial Narrow", Arial, sans-serif'), t: 0.505, y: 0.4, w: 0.5, h: 0.55 },
      ],
      tail: [{ tex: txt(u4 ? 'W.Nr.20715' : 'W.Nr.19742', '#e6e3da', 640, 120, '700 76px "Arial Narrow", Arial, sans-serif'), y: 0.86, z: 3.44, w: 0.62, h: 0.12 }],
    };
    return build(cfg);
  }

  /* ============================================================== Fw 190 */
  function fw190() {
    const cfg = {
      L: 9.0, top: DE_A, under: DE_UNDER,
      body: [
        [0.035, 0.0, 0.42, 0.4, 0.4, DE_A], [0.07, 0.0, 0.88, 0.82, 0.82, DE_B, DE_YELLOW],
        [0.16, 0.02, 1.0, 0.92, 0.92, DE_A, DE_YELLOW], [0.26, 0.03, 0.96, 0.92, 0.92, DE_B, DE_YELLOW],
        [0.35, 0.05, 0.86, 0.88, 0.86, DE_A, DE_UNDER], [0.46, 0.06, 0.78, 0.82, 0.8, DE_B],
        [0.58, 0.05, 0.7, 0.72, 0.68, DE_A], [0.7, 0.06, 0.54, 0.54, 0.48, DE_B],
        [0.83, 0.08, 0.38, 0.4, 0.32, DE_A], [0.94, 0.12, 0.2, 0.24, 0.15, DE_B],
        [1.0, 0.16, 0.05, 0.08, 0.04],
      ],
      bands: [],
      radial: { lip: DE_B },
      wing: { halfSpan: 5.255, x0: 0.2, rootChord: 2.35, taper: 0.5, p: 3.8, leZ: -1.02, sweep: 0.36, dihedral: 0.085, y: -0.28, thick: 0.145, c: DE_A, u: DE_UNDER },
      hstab: { halfSpan: 1.82, x0: 0.08, rootChord: 1.1, taper: 0.48, p: 3.2, leZ: 3.25, sweep: 0.3, y: 0.22, thick: 0.11, c: DE_A, u: DE_UNDER },
      fin: { halfSpan: 1.98, rootChord: 1.88, taper: 0.42, p: 3.0, leZ: 2.56, sweep: 0.66, yBase: 0.34, thick: 0.11, c: DE_A, u: DE_A },
      fin2: { halfSpan: 1.7, rootChord: 0.66, taper: 0.25, p: 2.6, leZ: 3.35, sweep: 0.12, yBase: 0.42, thick: 0.135, c: DE_YELLOW, u: DE_YELLOW },
      canopy: { z0: -0.98, z1: 0.9, yb: 0.78, w: 0.68, h: 0.46, style: 'framed' },
      frameColor: 0x373f36,
      prop: { r: 0.34, len: 0.48, blades: 3, radius: 1.65, bladeW: 0.42, color: 0x323a31, tip: 0xdfb02e },
      exhaust: null, mast: [1.08, 0.52], antenna: true,
    };
    const cross = DECAL.balken();
    cfg.decals = {
      wing: [
        { tex: cross, x: -3.05, w: 1.38, h: 1.38, top: true }, { tex: cross, x: 3.05, w: 1.38, h: 1.38, top: true },
        { tex: cross, x: 3.05, w: 1.38, h: 1.38, top: false }, { tex: cross, x: -3.05, w: 1.38, h: 1.38, top: false },
      ],
      side: [
        { tex: cross, t: 0.6, y: 0.1, w: 0.6, h: 0.6 },
        { tex: txt('1', '#181b1c', 200, 220, '700 190px "Arial Narrow", Arial, sans-serif'), t: 0.5, y: 0.3, w: 0.5, h: 0.55 },
      ],
      tail: [{ tex: txt('W.Nr.171832', '#e6e3da', 640, 120, '700 76px "Arial Narrow", Arial, sans-serif'), y: 0.94, z: 3.5, w: 0.64, h: 0.12 }],
    };
    return build(cfg);
  }

  /* ============================================================= Spitfire */
  function spitfire() {
    const cfg = {
      L: 9.12, top: UK_A, under: UK_UNDER,
      body: [
        [0.035, -0.05, 0.16, 0.14, 0.14], [0.09, -0.02, 0.42, 0.38, 0.38],
        [0.19, 0.01, 0.58, 0.52, 0.52, UK_B], [0.3, 0.03, 0.64, 0.62, 0.6, UK_A],
        [0.42, 0.04, 0.64, 0.68, 0.64, UK_B], [0.54, 0.04, 0.6, 0.66, 0.58, UK_A],
        [0.66, 0.05, 0.48, 0.52, 0.44, UK_B], [0.78, 0.08, 0.34, 0.38, 0.3, UK_A],
        [0.9, 0.11, 0.2, 0.24, 0.16, UK_B], [1.0, 0.15, 0.04, 0.08, 0.04],
      ],
      bands: [[0.43, 0.448, UK_SKY, UK_UNDER, 0.02]],
      wing: { halfSpan: 4.93, x0: 0.12, rootChord: 2.45, taper: 0.03, p: 2.05, leZ: -1.02, sweep: 0.28, dihedral: 0.115, y: -0.18, thick: 0.13, c: UK_A, u: UK_UNDER },
      hstab: { halfSpan: 1.55, x0: 0.06, rootChord: 0.95, taper: 0.05, p: 2.05, leZ: 3.45, sweep: 0.05, y: 0.2, thick: 0.1, c: UK_A, u: UK_UNDER },
      fin: { halfSpan: 1.66, rootChord: 1.38, taper: 0.05, p: 2.05, leZ: 2.7, sweep: 0.1, yBase: 0.4, thick: 0.1, c: UK_A, u: UK_A },
      canopy: { z0: -0.86, z1: 0.82, yb: 0.66, w: 0.54, h: 0.45, style: 'framed' },
      frameColor: 0x39423a,
      prop: { r: 0.28, len: 0.58, blades: 4, radius: 1.62, bladeW: 0.27, color: UK_SKY, tip: 0xd9b23a },
      exhaust: { n: 6, t0: 0.15, t1: 0.26, x: 0.3, y: 0.12 },
      mast: [0.98, 0.5], antenna: true,
      extras: [
        { geo: new THREE.SphereGeometry(1, 10, 8), color: UK_UNDER, pos: [1.72, -0.3, 0.35], scale: [0.34, 0.13, 0.56], rot: [0.08, 0, 0] },
        { geo: new THREE.SphereGeometry(1, 10, 8), color: UK_UNDER, pos: [-1.5, -0.28, 0.35], scale: [0.22, 0.11, 0.42] },
        { geo: new THREE.SphereGeometry(1, 10, 8), color: UK_UNDER, pos: [0, -0.42, -2.45], scale: [0.16, 0.16, 0.5] },
      ],
    };
    const rnd = DECAL.raf(true);
    cfg.decals = {
      wing: [
        { tex: rnd, x: -3.45, w: 1.55, h: 1.55, top: true }, { tex: rnd, x: 3.45, w: 1.55, h: 1.55, top: true },
        { tex: rnd, x: 3.45, w: 1.55, h: 1.55, top: false }, { tex: rnd, x: -3.45, w: 1.55, h: 1.55, top: false },
      ],
      side: [
        { tex: rnd, t: 0.66, y: 0.0, w: 0.62, h: 0.62 },
        { tex: txt('JE\u00b7J', UK_SKY, 420, 150, '700 104px "Arial Narrow", Arial, sans-serif'), t: 0.52, y: 0.26, w: 0.56, h: 0.2 },
      ],
      tail: [{ tex: txt('MK392', '#e6e3da', 512, 120, '700 84px "Arial Narrow", Arial, sans-serif'), y: 0.82, z: 3.34, w: 0.44, h: 0.13 }],
      finFlash: { tex: DECAL.finFlash(), w: 0.42, h: 0.72, y: 1.2, z: 3.42 },
    };
    return build(cfg);
  }

  /* ============================================================== Tempest */
  function tempest() {
    const cfg = {
      L: 10.26, top: UK_A, under: UK_UNDER,
      body: [
        [0.035, -0.04, 0.22, 0.2, 0.2], [0.08, -0.02, 0.5, 0.5, 0.48],
        [0.2, 0.0, 0.64, 0.62, 0.6, UK_B], [0.32, 0.03, 0.72, 0.7, 0.68, UK_A],
        [0.43, 0.05, 0.78, 0.78, 0.78, UK_B], [0.54, 0.05, 0.76, 0.78, 0.76, UK_A],
        [0.66, 0.05, 0.64, 0.62, 0.56, UK_B], [0.78, 0.07, 0.46, 0.46, 0.38, UK_A],
        [0.9, 0.11, 0.28, 0.3, 0.2, UK_B], [1.0, 0.16, 0.06, 0.1, 0.05],
      ],
      bands: [[0.44, 0.458, UK_SKY, UK_UNDER, 0.02]],
      wing: { halfSpan: 6.25, x0: 0.25, rootChord: 2.95, taper: 0.5, p: 3.6, leZ: -1.3, sweep: 0.55, dihedral: 0.06, y: -0.3, thick: 0.15, c: UK_A, u: UK_UNDER },
      hstab: { halfSpan: 2.25, x0: 0.12, rootChord: 1.3, taper: 0.48, p: 3.2, leZ: 3.75, sweep: 0.38, y: 0.22, thick: 0.11, c: UK_A, u: UK_UNDER },
      fin: { halfSpan: 2.18, rootChord: 1.95, taper: 0.45, p: 3.0, leZ: 2.9, sweep: 0.66, yBase: 0.36, thick: 0.12, c: UK_A, u: UK_A },
      canopy: { z0: -0.96, z1: 1.22, yb: 0.8, w: 0.66, h: 0.5, style: 'bubble' },
      frameColor: 0x39423a,
      pods: [{
        intake: [0, -0.56, -3.52, 0.22, 0.17],
        rings: [[-3.52, -0.46, 0.36, 0.1, 0.28], [-3.1, -0.5, 0.62, 0.28, 0.5], [-2.0, -0.5, 0.66, 0.36, 0.5], [-1.1, -0.48, 0.58, 0.3, 0.38], [-0.65, -0.42, 0.38, 0.16, 0.18]],
      }],
      prop: { r: 0.3, len: 0.72, blades: 4, radius: 1.98, bladeW: 0.36, color: UK_SKY, tip: 0xd9b23a },
      exhaust: { n: 6, t0: 0.16, t1: 0.28, x: 0.33, y: 0.16 },
      mast: [1.18, 0.48], antenna: true,
    };
    const rnd = DECAL.raf(true);
    cfg.decals = {
      wing: [
        { tex: rnd, x: -4.35, w: 1.85, h: 1.85, top: true }, { tex: rnd, x: 4.35, w: 1.85, h: 1.85, top: true },
        { tex: rnd, x: 4.35, w: 1.85, h: 1.85, top: false }, { tex: rnd, x: -4.35, w: 1.85, h: 1.85, top: false },
      ],
      side: [
        { tex: rnd, t: 0.7, y: 0.02, w: 0.64, h: 0.64 },
        { tex: txt('JF\u00b7A', UK_SKY, 420, 150, '700 104px "Arial Narrow", Arial, sans-serif'), t: 0.54, y: 0.28, w: 0.58, h: 0.2 },
      ],
      tail: [{ tex: txt('EJ600', '#e6e3da', 512, 120, '700 84px "Arial Narrow", Arial, sans-serif'), y: 0.94, z: 3.72, w: 0.48, h: 0.13 }],
      finFlash: { tex: DECAL.finFlash(), w: 0.46, h: 0.86, y: 1.36, z: 3.86 },
    };
    return build(cfg);
  }

  /* ================================================================ Yak-3 */
  function yak3() {
    const cfg = {
      L: 8.5, top: SU_A, under: SU_UNDER,
      body: [
        [0.03, -0.05, 0.16, 0.15, 0.15], [0.08, -0.02, 0.42, 0.4, 0.4],
        [0.18, 0.0, 0.56, 0.54, 0.52], [0.3, 0.02, 0.64, 0.66, 0.62, SU_B],
        [0.42, 0.03, 0.66, 0.72, 0.66], [0.55, 0.04, 0.62, 0.66, 0.58, SU_B],
        [0.64, 0.05, 0.5, 0.42, 0.42], [0.76, 0.07, 0.38, 0.34, 0.3, SU_B],
        [0.88, 0.1, 0.24, 0.26, 0.18], [1.0, 0.15, 0.05, 0.09, 0.04],
      ],
      bands: [[0.83, 0.86, 0xe9e7df, 0xe9e7df, 0.02], [0.875, 0.905, 0xe9e7df, 0xe9e7df, 0.02]],
      wing: { halfSpan: 4.6, x0: 0.15, rootChord: 2.1, taper: 0.52, p: 3.4, leZ: -1.0, sweep: 0.45, dihedral: 0.09, y: -0.2, thick: 0.14, c: SU_A, u: SU_UNDER },
      hstab: { halfSpan: 1.55, x0: 0.06, rootChord: 0.95, taper: 0.45, p: 2.8, leZ: 3.15, sweep: 0.28, y: 0.22, thick: 0.1, c: SU_A, u: SU_UNDER },
      fin: { halfSpan: 1.58, rootChord: 1.25, taper: 0.45, p: 2.8, leZ: 2.52, sweep: 0.48, yBase: 0.35, thick: 0.1, c: SU_A, u: SU_A },
      canopy: { z0: -0.82, z1: 0.76, yb: 0.64, w: 0.56, h: 0.44, style: 'bubble' },
      frameColor: 0x3d483d,
      prop: { r: 0.27, len: 0.58, blades: 3, radius: 1.45, bladeW: 0.28, color: SU_RED, tip: 0xd9b23a },
      exhaust: { n: 6, t0: 0.15, t1: 0.27, x: 0.29, y: 0.12 },
      extras: [{ geo: new THREE.SphereGeometry(1, 10, 8), color: SU_UNDER, pos: [0, -0.4, -2.2], scale: [0.18, 0.16, 0.62] }],
      mast: [0.98, 0.5], antenna: true,
    };
    const star = DECAL.redStar();
    cfg.decals = {
      wing: [
        { tex: star, x: -3.15, w: 1.15, h: 1.15, top: true }, { tex: star, x: 3.15, w: 1.15, h: 1.15, top: true },
        { tex: star, x: 3.15, w: 1.15, h: 1.15, top: false }, { tex: star, x: -3.15, w: 1.15, h: 1.15, top: false },
      ],
      side: [
        { tex: star, t: 0.7, y: 0.04, w: 0.46, h: 0.46 },
        { tex: txt('3', '#ece9de', 180, 220, '700 196px "Arial Narrow", Arial, sans-serif'), t: 0.48, y: 0.3, w: 0.34, h: 0.44 },
      ],
      tail: [{ tex: txt('14', '#ece9de', 320, 160, '700 128px "Arial Narrow", Arial, sans-serif'), y: 0.98, z: 3.22, w: 0.34, h: 0.18 }],
    };
    return build(cfg);
  }

  /* =============================================================== Yak-9T */
  function yak9t() {
    const cfg = {
      L: 8.66, top: SU_A, under: SU_UNDER,
      body: [
        [0.03, -0.05, 0.17, 0.16, 0.16], [0.08, -0.02, 0.44, 0.42, 0.42],
        [0.18, 0.0, 0.58, 0.56, 0.54], [0.3, 0.02, 0.66, 0.68, 0.64, SU_B],
        [0.42, 0.03, 0.68, 0.74, 0.68], [0.54, 0.04, 0.64, 0.7, 0.62, SU_B],
        [0.64, 0.05, 0.52, 0.5, 0.46], [0.76, 0.07, 0.4, 0.4, 0.32, SU_B],
        [0.88, 0.1, 0.26, 0.28, 0.2], [1.0, 0.15, 0.05, 0.09, 0.04],
      ],
      bands: [[0.86, 0.89, 0xe9e7df, 0xe9e7df, 0.02]],
      wing: { halfSpan: 4.87, x0: 0.15, rootChord: 2.2, taper: 0.52, p: 3.3, leZ: -1.02, sweep: 0.45, dihedral: 0.09, y: -0.22, thick: 0.14, c: SU_A, u: SU_UNDER },
      hstab: { halfSpan: 1.65, x0: 0.06, rootChord: 1.0, taper: 0.45, p: 2.8, leZ: 3.3, sweep: 0.28, y: 0.22, thick: 0.1, c: SU_A, u: SU_UNDER },
      fin: { halfSpan: 1.68, rootChord: 1.35, taper: 0.45, p: 2.8, leZ: 2.62, sweep: 0.48, yBase: 0.35, thick: 0.1, c: SU_A, u: SU_A },
      canopy: { z0: -0.86, z1: 0.88, yb: 0.66, w: 0.58, h: 0.44, style: 'bubble' },
      frameColor: 0x3d483d,
      prop: { r: 0.3, len: 0.64, blades: 3, radius: 1.5, bladeW: 0.3, color: SU_RED, tip: 0xd9b23a },
      barrel: 2.2,
      exhaust: { n: 6, t0: 0.15, t1: 0.27, x: 0.3, y: 0.12 },
      mast: [1.0, 0.5], antenna: true,
    };
    const star = DECAL.redStar();
    cfg.decals = {
      wing: [
        { tex: star, x: -3.3, w: 1.15, h: 1.15, top: true }, { tex: star, x: 3.3, w: 1.15, h: 1.15, top: true },
        { tex: star, x: 3.3, w: 1.15, h: 1.15, top: false }, { tex: star, x: -3.3, w: 1.15, h: 1.15, top: false },
      ],
      side: [
        { tex: star, t: 0.71, y: 0.04, w: 0.46, h: 0.46 },
        { tex: txt('12', '#ece9de', 320, 200, '700 170px "Arial Narrow", Arial, sans-serif'), t: 0.48, y: 0.32, w: 0.46, h: 0.36 },
      ],
      tail: [{ tex: txt('9T', '#ece9de', 260, 160, '700 128px "Arial Narrow", Arial, sans-serif'), y: 1.02, z: 3.36, w: 0.32, h: 0.18 }],
    };
    return build(cfg);
  }

  /* =============================================================== A6M5 */
  function a6m5() {
    const cfg = {
      L: 9.12, top: JP_A, under: JP_UNDER,
      body: [
        [0.03, 0.0, 0.36, 0.34, 0.34, JP_COWL], [0.065, 0.0, 0.82, 0.76, 0.76, JP_COWL],
        [0.15, 0.01, 0.9, 0.84, 0.84, JP_COWL], [0.25, 0.03, 0.84, 0.82, 0.82, JP_B],
        [0.36, 0.04, 0.76, 0.78, 0.76, JP_A], [0.48, 0.04, 0.72, 0.75, 0.72, JP_B],
        [0.6, 0.04, 0.62, 0.64, 0.56, JP_A], [0.72, 0.05, 0.48, 0.5, 0.4, JP_B],
        [0.84, 0.08, 0.34, 0.36, 0.26, JP_A], [0.94, 0.12, 0.2, 0.22, 0.14, JP_B],
        [1.0, 0.16, 0.05, 0.08, 0.04],
      ],
      bands: [[0.9, 0.93, 0xe9e7df, 0xe9e7df, 0.02], [0.93, 0.96, 0xb5271f, 0xb5271f, 0.02]],
      radial: { lip: JP_COWL, gill: false },
      wing: { halfSpan: 5.5, x0: 0.2, rootChord: 2.25, taper: 0.22, p: 2.2, leZ: -1.15, sweep: 0.35, dihedral: 0.12, y: -0.22, thick: 0.14, c: JP_A, u: JP_UNDER },
      hstab: { halfSpan: 1.9, x0: 0.08, rootChord: 1.0, taper: 0.15, p: 2.2, leZ: 3.35, sweep: 0.15, y: 0.2, thick: 0.1, c: JP_A, u: JP_UNDER },
      fin: { halfSpan: 1.52, rootChord: 1.36, taper: 0.25, p: 2.4, leZ: 2.68, sweep: 0.42, yBase: 0.38, thick: 0.1, c: JP_A, u: JP_A },
      canopy: { z0: -1.0, z1: 1.05, yb: 0.7, w: 0.54, h: 0.48, style: 'greenhouse' },
      frameColor: 0x2e3830,
      prop: { r: 0.26, len: 0.5, blades: 3, radius: 1.45, bladeW: 0.26, color: 0x8f9494, tip: 0xc9c5b8 },
      exhaust: null, mast: [1.08, 0.46], antenna: true,
    };
    const hi = DECAL.hinomaru(true), hiPlain = DECAL.hinomaru(false);
    cfg.decals = {
      wing: [
        { tex: hi, x: -3.55, w: 1.5, h: 1.5, top: true }, { tex: hi, x: 3.55, w: 1.5, h: 1.5, top: true },
        { tex: hiPlain, x: 3.55, w: 1.3, h: 1.3, top: false }, { tex: hiPlain, x: -3.55, w: 1.3, h: 1.3, top: false },
      ],
      side: [{ tex: hi, t: 0.74, y: 0.02, w: 0.62, h: 0.62 }],
      tail: [{ tex: txt('343-121', '#e9e6dc', 560, 140, '700 96px "Arial Narrow", Arial, sans-serif'), y: 0.86, z: 3.56, w: 0.66, h: 0.17 }],
    };
    return build(cfg);
  }

  /* =============================================================== Ki-84 */
  function ki84() {
    const cfg = {
      L: 9.95, top: JP_A, under: JP_UNDER,
      body: [
        [0.03, -0.04, 0.22, 0.2, 0.2], [0.08, -0.02, 0.56, 0.54, 0.52],
        [0.18, 0.0, 0.72, 0.66, 0.66], [0.3, 0.02, 0.78, 0.76, 0.74, JP_B],
        [0.42, 0.04, 0.78, 0.82, 0.8, JP_A], [0.55, 0.04, 0.72, 0.78, 0.72, JP_B],
        [0.66, 0.05, 0.58, 0.6, 0.52, JP_A], [0.78, 0.07, 0.44, 0.46, 0.36, JP_B],
        [0.9, 0.11, 0.28, 0.3, 0.2, JP_A], [1.0, 0.16, 0.06, 0.1, 0.05],
      ],
      bands: [[0.8, 0.825, 0xdfb02e, 0xdfb02e, 0.02]],
      wing: { halfSpan: 5.62, x0: 0.2, rootChord: 2.45, taper: 0.5, p: 3.2, leZ: -1.2, sweep: 0.5, dihedral: 0.085, y: -0.25, thick: 0.145, c: JP_A, u: JP_UNDER },
      hstab: { halfSpan: 2.0, x0: 0.1, rootChord: 1.25, taper: 0.46, p: 3.0, leZ: 3.7, sweep: 0.34, y: 0.24, thick: 0.11, c: JP_A, u: JP_UNDER },
      fin: { halfSpan: 2.0, rootChord: 1.76, taper: 0.42, p: 2.8, leZ: 2.84, sweep: 0.66, yBase: 0.42, thick: 0.11, c: JP_A, u: JP_A },
      canopy: { z0: -0.98, z1: 1.08, yb: 0.78, w: 0.62, h: 0.48, style: 'bubble' },
      frameColor: 0x343f34,
      prop: { r: 0.32, len: 0.68, blades: 4, radius: 1.55, bladeW: 0.3, color: 0x7b6a52, tip: 0xd9b23a },
      exhaust: { n: 6, t0: 0.15, t1: 0.27, x: 0.33, y: 0.15 },
      mast: [1.15, 0.44], antenna: true,
      extras: [{ geo: new THREE.SphereGeometry(1, 10, 8), color: JP_UNDER, pos: [0, -0.45, -2.75], scale: [0.2, 0.16, 0.58] }],
    };
    const hi = DECAL.hinomaru(true), hiPlain = DECAL.hinomaru(false);
    cfg.decals = {
      wing: [
        { tex: hi, x: -3.75, w: 1.4, h: 1.4, top: true }, { tex: hi, x: 3.75, w: 1.4, h: 1.4, top: true },
        { tex: hiPlain, x: 3.75, w: 1.25, h: 1.25, top: false }, { tex: hiPlain, x: -3.75, w: 1.25, h: 1.25, top: false },
      ],
      side: [{ tex: hi, t: 0.72, y: 0.04, w: 0.62, h: 0.62 }],
      tail: [{ tex: txt('24', '#e9e6dc', 300, 160, '700 128px "Arial Narrow", Arial, sans-serif'), y: 1.08, z: 3.86, w: 0.36, h: 0.2 }],
    };
    return build(cfg);
  }

  /* ======================================================== modern jets */
  /* Modern fighter planforms. Body rings are [t, y, half-width m, top half-height m]
   * with the belly depth set by o.hb. Wing / tail / canard surfaces are lists of
   * [x, leZ, chord, y, thickFrac] stations in metres taken from the real
   * aircraft's outlined planform (nose at z = -L/2, tail at z = +L/2). */
  const F35_BASE = {
    L: 15.7, top: 0x707880, under: 0x5c646b, accent: 0x444c52, radome: 0x343b40,
    hb: 0.8, pow: 3.0,
    body: [
      [0.014, 0, 0.07, 0.04], [0.05, 0, 0.52, 0.24], [0.10, 0.01, 1.02, 0.38],
      [0.16, 0.03, 1.62, 0.52], [0.23, 0.06, 2.35, 0.68], [0.33, 0.08, 3.15, 0.82],
      [0.45, 0.08, 3.55, 0.86], [0.58, 0.06, 3.35, 0.82], [0.70, 0.04, 2.85, 0.72],
      [0.82, 0.02, 2.2, 0.6], [0.91, 0, 1.75, 0.5], [0.97, 0, 1.45, 0.42], [0.992, 0, 1.3, 0.3],
    ],
    wing: {
      stations: [[0.65, -0.645, 5.69, -0.06, 0.06], [3.0, 1.327, 3.72, -0.04, 0.055], [5.35, 2.645, 1.75, -0.02, 0.05]],
    },
    hstab: { stations: [[0.6, 5.2, 2.8, 0.2, 0.05], [3.35, 7.3, 0.72, 0.16, 0.045]] },
    fin: {
      leZ: 4.1, yBase: 0.56,
      stations: [[0, 4.1, 2.4, 0, 0.055], [1.2, 5.25, 1.3, 0, 0.05], [2.35, 6.33, 0.72, 0, 0.04]],
    },
    twinTail: { x: 1.28, cant: 0.44 },
    nozzles: [{ x: 0, y: 0.02, r: 0.72 }],
    intakes: [
      { x: -1.18, y: -0.22, t0: 0.2, t1: 0.58, w: 0.74, h: 0.5, box: true },
      { x: 1.18, y: -0.22, t0: 0.2, t1: 0.58, w: 0.74, h: 0.5, box: true },
    ],
    canopy: { z0: -4.95, z1: -2.55, yb: 0.62, w: 0.74, h: 0.38, style: 'bubble' },
  };
  const EFT_BASE = {
    L: 15.96, top: 0x7e8890, under: 0x8e9aa3, accent: 0x4a545c, radome: 0x363e44,
    hb: 0.82, pow: 2.8,
    body: [
      [0.014, 0, 0.06, 0.04], [0.05, 0, 0.5, 0.25], [0.10, 0.01, 0.92, 0.4],
      [0.17, 0.03, 1.45, 0.55], [0.25, 0.06, 2.15, 0.72], [0.36, 0.08, 2.95, 0.86],
      [0.5, 0.08, 3.25, 0.9], [0.64, 0.06, 3.05, 0.84], [0.78, 0.04, 2.45, 0.7],
      [0.88, 0.02, 1.95, 0.56], [0.95, 0, 1.75, 0.46], [0.99, 0, 1.6, 0.36],
    ],
    wing: {
      stations: [[0.85, -2.2, 8.2, 0.02, 0.045], [3.2, 0.684, 4.5, 0.04, 0.042], [5.475, 3.24, 0.95, 0.06, 0.04]],
    },
    canards: { stations: [[0.5, -4.5, 1.55, 0.42, 0.045], [2.85, -2.95, 0.55, 0.48, 0.04]] },
    hstab: null,
    fin: {
      leZ: 4.15, yBase: 0.58,
      stations: [[0, 4.15, 2.7, 0, 0.05], [1.7, 5.66, 1.5, 0, 0.045], [3.45, 7.2, 0.65, 0, 0.04]],
    },
    nozzles: [{ x: -0.55, y: 0.03, r: 0.47 }, { x: 0.55, y: 0.03, r: 0.47 }],
    intakes: [
      { x: -0.82, y: -0.3, t0: 0.2, t1: 0.62, w: 0.82, h: 0.52, box: true },
      { x: 0.82, y: -0.3, t0: 0.2, t1: 0.62, w: 0.82, h: 0.52, box: true },
    ],
    canopy: { z0: -4.95, z1: -2.45, yb: 0.6, w: 0.72, h: 0.38, style: 'bubble' },
    irst: 0.14, tipRails: 2,
  };

  const JETS = {
    /* ---------------------------------------------------- United States */
    f22a: {
      L: 18.92, nation: 'us', top: 0x6a7277, under: 0x5e666b, accent: 0x3a4247, radome: 0x2f363a,
      hb: 0.78, pow: 3.0,
      body: [
        [0.012, 0, 0.06, 0.035], [0.045, 0, 0.46, 0.2], [0.085, 0.01, 0.92, 0.32],
        [0.14, 0.02, 1.45, 0.43], [0.21, 0.05, 2.0, 0.54], [0.30, 0.06, 2.85, 0.66],
        [0.40, 0.07, 3.35, 0.74], [0.52, 0.07, 3.45, 0.74], [0.64, 0.05, 3.05, 0.68],
        [0.76, 0.03, 2.55, 0.60], [0.86, 0.01, 2.25, 0.52], [0.93, 0, 2.05, 0.46],
        [0.975, 0, 1.95, 0.4], [0.992, 0, 1.85, 0.32],
      ],
      wing: {
        stations: [[0.65, -0.85, 7.35, -0.1, 0.05], [3.7, 1.9, 4.3, -0.13, 0.05], [6.78, 4.55, 1.85, -0.16, 0.045]],
      },
      hstab: {
        stations: [[0.7, 5.15, 3.85, 0.24, 0.05], [2.5, 6.75, 2.45, 0.22, 0.05], [4.42, 8.35, 0.9, 0.2, 0.045]],
      },
      fin: {
        leZ: 5.35, yBase: 0.55,
        stations: [[0, 5.35, 2.95, 0, 0.055], [1.5, 6.9, 1.65, 0, 0.05], [3.0, 8.25, 0.8, 0, 0.04]],
      },
      twinTail: { x: 1.6, cant: 0.48 },
      nozzles: [{ x: -0.74, y: 0.02, r: 0.5, rect: true }, { x: 0.74, y: 0.02, r: 0.5, rect: true }],
      intakes: [
        { x: -1.32, y: -0.22, t0: 0.2, t1: 0.6, w: 0.86, h: 0.56, box: true },
        { x: 1.32, y: -0.22, t0: 0.2, t1: 0.6, w: 0.86, h: 0.56, box: true },
      ],
      canopy: { z0: -5.7, z1: -2.75, yb: 0.55, w: 0.82, h: 0.42, style: 'bubble' },
    },
    f35a: { ...F35_BASE, nation: 'us' },
    fa18e: {
      L: 18.31, nation: 'us', top: 0x7a838b, under: 0x98a4ad, accent: 0x2c3e57, radome: 0x3a4248,
      hb: 0.85, pow: 2.7,
      body: [
        [0.014, 0, 0.07, 0.04], [0.05, 0, 0.55, 0.26], [0.10, 0.02, 0.98, 0.42],
        [0.17, 0.04, 1.5, 0.58], [0.25, 0.08, 2.1, 0.74], [0.35, 0.1, 2.85, 0.86],
        [0.48, 0.1, 3.0, 0.86], [0.62, 0.08, 2.9, 0.8], [0.76, 0.05, 2.75, 0.7],
        [0.88, 0.02, 2.55, 0.62], [0.95, 0, 2.35, 0.54], [0.985, 0, 2.2, 0.46], [0.996, 0, 2.0, 0.36],
      ],
      wing: {
        stations: [[0.85, -0.7, 4.95, 0.05, 0.055], [4.3, 0.9, 2.55, 0.09, 0.05], [6.4, 2.05, 1.8, 0.16, 0.045]],
      },
      lerx: {
        stations: [[0.5, -6.55, 1.9, 0.44, 0.045], [1.15, -4.6, 4.4, 0.38, 0.04], [1.85, -1.75, 5.1, 0.14, 0.035]],
      },
      hstab: { stations: [[0.7, 5.2, 2.6, 0.24, 0.05], [3.3, 7.05, 0.8, 0.2, 0.045]] },
      fin: {
        leZ: 4.5, yBase: 0.5,
        stations: [[0, 4.5, 2.6, 0, 0.055], [1.5, 5.92, 1.3, 0, 0.05], [2.9, 7.25, 0.78, 0, 0.04]],
      },
      twinTail: { x: 1.55, cant: 0.34 },
      nozzles: [{ x: -0.78, y: 0.03, r: 0.5 }, { x: 0.78, y: 0.03, r: 0.5 }],
      intakes: [
        { x: -1.16, y: -0.2, t0: 0.22, t1: 0.6, w: 0.8, h: 0.5, box: true },
        { x: 1.16, y: -0.2, t0: 0.22, t1: 0.6, w: 0.8, h: 0.5, box: true },
      ],
      canopy: { z0: -5.55, z1: -2.8, yb: 0.66, w: 0.8, h: 0.4, style: 'bubble' },
      tipRails: 2,
    },

    /* ------------------------------------------------------------ Germany */
    eft_de: { ...EFT_BASE, nation: 'de' },
    tornado_ecr: {
      L: 16.72, nation: 'de', top: 0x5b6a5f, under: 0x66727a, accent: 0x2f3c33, radome: 0x2c3430,
      hb: 0.85, pow: 2.8,
      body: [
        [0.014, 0, 0.06, 0.04], [0.05, 0, 0.5, 0.26], [0.10, 0.02, 0.88, 0.42],
        [0.17, 0.05, 1.4, 0.58], [0.26, 0.08, 2.0, 0.74], [0.38, 0.1, 2.7, 0.88],
        [0.54, 0.1, 2.95, 0.92], [0.68, 0.08, 2.8, 0.86], [0.82, 0.05, 2.4, 0.74],
        [0.92, 0.02, 2.1, 0.6], [0.97, 0, 1.95, 0.5], [0.995, 0, 1.85, 0.42],
      ],
      wing: {
        stations: [[0.75, -0.95, 3.45, 0.34, 0.06], [3.6, 0.75, 1.95, 0.2, 0.055], [6.55, 2.1, 0.95, 0.03, 0.05]],
      },
      hstab: { stations: [[0.6, 6.0, 2.3, 0.5, 0.05], [3.3, 7.75, 0.68, 0.46, 0.045]] },
      fin: {
        leZ: 4.4, yBase: 0.62,
        stations: [[0, 4.4, 3.7, 0, 0.05], [2.0, 6.25, 2.3, 0, 0.045], [4.0, 7.05, 0.95, 0, 0.04]],
      },
      nozzles: [{ x: -0.55, y: 0.06, r: 0.48 }, { x: 0.55, y: 0.06, r: 0.48 }],
      intakes: [
        { x: -1.18, y: -0.06, t0: 0.22, t1: 0.6, w: 0.82, h: 0.56, box: true },
        { x: 1.18, y: -0.06, t0: 0.22, t1: 0.6, w: 0.82, h: 0.56, box: true },
      ],
      canopy: { z0: -5.15, z1: -1.35, yb: 0.7, w: 0.74, h: 0.42, style: 'tandem' },
      tipPods: [0.17, 2.1, 0x35443a],
    },

    /* ----------------------------------------------------------- Britain */
    eft_uk: { ...EFT_BASE, nation: 'uk', top: 0x7d8891, under: 0x8e9ba4, accent: 0x4a545c, radome: 0x30383e },
    f35b: {
      ...F35_BASE, nation: 'uk', top: 0x6c757d, under: 0x586169, accent: 0x3e464c, radome: 0x30373b,
      nozzles: [{ x: 0, y: 0.02, r: 0.74 }],
      extras: [
        // lift-fan hatch behind the cockpit and the raised dorsal spine
        { geo: new THREE.BoxGeometry(0.98, 0.14, 1.45), color: 0x5a636a, pos: [0, 0.94, -1.45] },
        { geo: new THREE.BoxGeometry(0.86, 0.03, 1.2), color: 0x39434a, pos: [0, 1.015, -1.45] },
        { geo: new THREE.BoxGeometry(0.72, 0.12, 2.6), color: 0x646d75, pos: [0, 0.92, 0.2] },
      ],
    },

    /* ------------------------------------------------------------ Russia */
    su57: {
      L: 20.1, nation: 'su', top: 0x4c565c, under: 0x58646b, accent: 0x2a3238, radome: 0x262d32,
      hb: 0.75, pow: 2.9,
      body: [
        [0.012, 0, 0.06, 0.035], [0.045, 0, 0.46, 0.2], [0.09, 0.01, 0.9, 0.3],
        [0.15, 0.03, 1.4, 0.42], [0.22, 0.05, 1.95, 0.54], [0.31, 0.06, 2.85, 0.68],
        [0.42, 0.06, 3.9, 0.78], [0.55, 0.06, 4.15, 0.8], [0.67, 0.04, 3.65, 0.74],
        [0.78, 0.02, 3.0, 0.64], [0.87, 0, 2.6, 0.54], [0.94, 0, 2.45, 0.46],
        [0.98, 0, 2.3, 0.4], [0.994, 0, 2.1, 0.3],
      ],
      wing: {
        stations: [[0.9, -1.37, 8.87, -0.06, 0.05], [3.9, 1.74, 5.1, -0.1, 0.05], [7.05, 5.0, 1.15, -0.14, 0.045]],
      },
      lerx: { stations: [[0.5, -4.4, 1.75, 0.36, 0.04], [2.35, -2.9, 0.6, 0.34, 0.035]] },
      hstab: { stations: [[0.7, 6.1, 3.1, 0.2, 0.05], [4.1, 8.45, 0.8, 0.16, 0.045]] },
      fin: {
        leZ: 5.65, yBase: 0.55,
        stations: [[0, 5.65, 2.55, 0, 0.05], [1.6, 7.2, 1.5, 0, 0.045], [3.2, 8.5, 0.72, 0, 0.04]],
      },
      twinTail: { x: 1.85, cant: 0.45 },
      nozzles: [{ x: -1.05, y: 0.02, r: 0.6 }, { x: 1.05, y: 0.02, r: 0.6 }],
      intakes: [
        { x: -1.55, y: -0.22, t0: 0.2, t1: 0.56, w: 0.82, h: 0.5, box: true },
        { x: 1.55, y: -0.22, t0: 0.2, t1: 0.56, w: 0.82, h: 0.5, box: true },
      ],
      canopy: { z0: -6.05, z1: -3.2, yb: 0.54, w: 0.74, h: 0.38, style: 'bubble' },
      probe: 1.0, irst: 0.13,
    },
    su35s: {
      L: 21.9, nation: 'su', top: 0x5b7184, under: 0x7ea3c2, accent: 0x9ab8d2, radome: 0x8e9ea8,
      hb: 0.8, pow: 2.7,
      body: [
        [0.012, 0, 0.07, 0.04], [0.045, 0, 0.52, 0.24], [0.09, 0.01, 0.98, 0.36],
        [0.15, 0.03, 1.45, 0.48], [0.22, 0.05, 2.05, 0.62], [0.31, 0.06, 2.75, 0.74],
        [0.42, 0.06, 3.45, 0.82], [0.54, 0.06, 3.65, 0.82], [0.66, 0.04, 3.35, 0.76],
        [0.78, 0.02, 3.0, 0.66], [0.88, 0, 2.6, 0.56], [0.94, 0, 1.9, 0.42],
        [0.975, 0, 0.95, 0.3], [0.992, 0, 0.55, 0.22], [0.998, 0, 0.3, 0.12],
      ],
      wing: {
        stations: [[1.1, -1.2, 7.57, -0.06, 0.05], [4.4, 1.77, 4.06, -0.09, 0.05], [7.65, 4.695, 1.35, -0.12, 0.045]],
      },
      hstab: { stations: [[1.85, 6.4, 2.9, 0.16, 0.05], [3.4, 7.75, 1.9, 0.14, 0.05], [4.95, 9.15, 0.7, 0.12, 0.045]] },
      fin: {
        leZ: 5.85, yBase: 0.55,
        stations: [[0, 5.85, 3.0, 0, 0.05], [1.65, 7.45, 1.75, 0, 0.045], [3.3, 8.85, 0.85, 0, 0.04]],
      },
      twinTail: { x: 1.95, cant: 0.03 },
      nacelles: [
        { x: -1.12, y: -0.05, t0: 0.54, t1: 0.985, w: 1.15, h: 0.6 },
        { x: 1.12, y: -0.05, t0: 0.54, t1: 0.985, w: 1.15, h: 0.6 },
      ],
      nozzles: [{ x: -1.15, y: 0, r: 0.56 }, { x: 1.15, y: 0, r: 0.56 }],
      intakes: [
        { x: -1.45, y: -0.2, t0: 0.17, t1: 0.56, w: 0.9, h: 0.52, box: true },
        { x: 1.45, y: -0.2, t0: 0.17, t1: 0.56, w: 0.9, h: 0.52, box: true },
      ],
      canopy: { z0: -6.3, z1: -3.45, yb: 0.58, w: 0.74, h: 0.4, style: 'bubble' },
      probe: 0.8, irst: 0.14, tipPods: [0.15, 1.9, 0x5f788c],
    },

    /* ------------------------------------------------------------- Japan */
    f15j: {
      L: 19.43, nation: 'jp', top: 0x56697b, under: 0x8aa7bd, accent: 0x3f5263, radome: 0x7b8a94,
      hb: 0.82, pow: 3.1,
      body: [
        [0.014, 0, 0.07, 0.04], [0.05, 0, 0.56, 0.26], [0.10, 0.02, 1.02, 0.42],
        [0.17, 0.04, 1.55, 0.58], [0.25, 0.07, 2.2, 0.74], [0.35, 0.09, 2.95, 0.88],
        [0.48, 0.09, 3.3, 0.92], [0.6, 0.07, 3.15, 0.88], [0.73, 0.05, 2.9, 0.8],
        [0.85, 0.03, 2.65, 0.68], [0.93, 0, 2.5, 0.58], [0.97, 0, 2.35, 0.5], [0.995, 0, 2.15, 0.4],
      ],
      wing: {
        stations: [[0.85, -0.6, 6.5, -0.02, 0.05], [3.6, 2.75, 3.5, -0.04, 0.05], [6.525, 5.0, 0.95, -0.06, 0.045]],
      },
      hstab: { stations: [[0.75, 5.9, 3.5, 0.18, 0.05], [2.6, 7.38, 2.2, 0.16, 0.05], [4.55, 8.9, 0.68, 0.12, 0.045]] },
      fin: {
        leZ: 5.55, yBase: 0.55,
        stations: [[0, 5.55, 2.85, 0, 0.05], [1.55, 7.0, 1.6, 0, 0.045], [3.1, 8.35, 0.8, 0, 0.04]],
      },
      twinTail: { x: 1.35, cant: 0.02 },
      nozzles: [{ x: -0.78, y: 0.02, r: 0.52 }, { x: 0.78, y: 0.02, r: 0.52 }],
      intakes: [
        { x: -1.1, y: -0.32, t0: 0.24, t1: 0.62, w: 0.9, h: 0.52, box: true },
        { x: 1.1, y: -0.32, t0: 0.24, t1: 0.62, w: 0.9, h: 0.52, box: true },
      ],
      canopy: { z0: -5.7, z1: -2.85, yb: 0.68, w: 0.78, h: 0.42, style: 'bubble' },
    },
    f2a: {
      L: 15.52, nation: 'jp', top: 0x3e5f85, under: 0x86a8c4, accent: 0x2c4666, radome: 0x7c8b95,
      hb: 0.85, pow: 2.8,
      body: [
        [0.014, 0, 0.07, 0.04], [0.055, 0, 0.62, 0.28], [0.11, 0.01, 1.12, 0.46],
        [0.18, 0.04, 1.72, 0.62], [0.27, 0.07, 2.45, 0.78], [0.37, 0.09, 2.95, 0.88],
        [0.5, 0.09, 3.05, 0.88], [0.64, 0.07, 2.85, 0.8], [0.77, 0.04, 2.35, 0.68],
        [0.88, 0.02, 1.85, 0.56], [0.95, 0, 1.5, 0.46], [0.985, 0, 1.25, 0.38], [0.996, 0, 1.05, 0.3],
      ],
      wing: {
        stations: [[0.7, -0.9, 5.3, 0.02, 0.055], [3.1, 1.12, 3.3, 0.04, 0.05], [5.565, 3.1, 1.0, 0.06, 0.045]],
      },
      lerx: { stations: [[0.35, -4.5, 2.0, 0.3, 0.04], [0.9, -2.9, 3.6, 0.24, 0.045], [1.45, -1.75, 4.55, 0.12, 0.045]] },
      hstab: { stations: [[0.6, 5.35, 2.1, 0.12, 0.05], [2.9, 7.15, 0.62, 0.1, 0.045]] },
      fin: {
        leZ: 3.95, yBase: 0.5,
        stations: [[0, 3.95, 2.65, 0, 0.05], [1.5, 5.35, 1.45, 0, 0.045], [3.05, 6.75, 0.78, 0, 0.04]],
      },
      nozzles: [{ x: 0, y: 0.03, r: 0.68 }],
      intakes: [{ x: 0, y: -0.62, t0: 0.25, t1: 0.62, w: 1.05, h: 0.46, box: false }],
      canopy: { z0: -5.0, z1: -2.35, yb: 0.66, w: 0.74, h: 0.4, style: 'bubble' },
      tipRails: 2,
    },
    f35a_jp: { ...F35_BASE, nation: 'jp' },

    /* ------------------------------------------------------------ France */
    rafale_c: {
      L: 15.27, nation: 'fr', top: 0x5d6770, under: 0x6d7982, accent: 0x39434b, radome: 0x343c42,
      hb: 0.84, pow: 2.8,
      body: [
        [0.014, 0, 0.06, 0.035], [0.055, 0, 0.54, 0.24], [0.105, 0.01, 0.94, 0.38],
        [0.17, 0.03, 1.45, 0.52], [0.25, 0.06, 2.15, 0.68], [0.36, 0.08, 2.85, 0.82],
        [0.5, 0.08, 3.1, 0.86], [0.64, 0.06, 2.85, 0.8], [0.77, 0.04, 2.35, 0.68],
        [0.87, 0.02, 1.9, 0.55], [0.94, 0, 1.7, 0.45], [0.985, 0, 1.55, 0.36], [0.995, 0, 1.35, 0.28],
      ],
      wing: {
        stations: [[0.8, -0.9, 6.5, 0.05, 0.045], [3.0, 1.48, 4.0, 0.07, 0.042], [5.45, 4.1, 0.95, 0.09, 0.04]],
      },
      canards: { stations: [[0.42, -4.2, 1.55, 0.42, 0.045], [2.35, -2.8, 0.5, 0.46, 0.04]] },
      hstab: null,
      fin: {
        leZ: 3.7, yBase: 0.55,
        stations: [[0, 3.7, 2.6, 0, 0.05], [1.4, 4.92, 1.4, 0, 0.045], [2.85, 6.05, 0.72, 0, 0.04]],
      },
      nozzles: [{ x: -0.52, y: 0.03, r: 0.45 }, { x: 0.52, y: 0.03, r: 0.45 }],
      intakes: [
        { x: -1.05, y: -0.18, t0: 0.2, t1: 0.58, w: 0.7, h: 0.46, box: true },
        { x: 1.05, y: -0.18, t0: 0.2, t1: 0.58, w: 0.7, h: 0.46, box: true },
      ],
      canopy: { z0: -4.7, z1: -2.2, yb: 0.62, w: 0.7, h: 0.36, style: 'bubble' },
      irst: 0.14, tipRails: 2,
    },

    /* ------------------------------------------------------------- China */
    j20: {
      L: 20.4, nation: 'cn', top: 0x3d454b, under: 0x333b41, accent: 0x232b30, radome: 0x262d32,
      hb: 0.78, pow: 2.9,
      body: [
        [0.012, 0, 0.06, 0.035], [0.045, 0, 0.5, 0.22], [0.09, 0.01, 0.95, 0.34],
        [0.15, 0.03, 1.45, 0.46], [0.22, 0.05, 2.0, 0.6], [0.31, 0.06, 2.85, 0.74],
        [0.42, 0.06, 3.65, 0.82], [0.54, 0.06, 3.9, 0.84], [0.66, 0.04, 3.45, 0.78],
        [0.78, 0.02, 2.95, 0.68], [0.88, 0, 2.65, 0.58], [0.95, 0, 2.55, 0.5],
        [0.985, 0, 2.5, 0.44], [0.996, 0, 2.3, 0.34],
      ],
      wing: {
        stations: [[1.0, -0.47, 8.2, -0.04, 0.05], [3.8, 2.15, 4.89, -0.06, 0.05], [6.5, 4.66, 1.25, -0.08, 0.045]],
      },
      canards: { stations: [[0.42, -5.85, 1.9, 0.42, 0.045], [2.75, -3.9, 0.52, 0.46, 0.04]] },
      hstab: null,
      fin: {
        leZ: 5.75, yBase: 0.55,
        stations: [[0, 5.75, 2.65, 0, 0.05], [1.55, 7.2, 1.5, 0, 0.045], [3.1, 8.45, 0.75, 0, 0.04]],
      },
      twinTail: { x: 1.45, cant: 0.35 },
      ventral: {
        leZ: 6.6, yBase: -0.5, cant: 0.25,
        stations: [[0, 6.6, 1.7, 0, 0.04], [1.25, 7.9, 0.6, 0, 0.035]],
      },
      nozzles: [{ x: -0.72, y: 0.02, r: 0.58 }, { x: 0.72, y: 0.02, r: 0.58 }],
      intakes: [
        { x: -1.2, y: -0.2, t0: 0.19, t1: 0.55, w: 0.8, h: 0.5, box: true },
        { x: 1.2, y: -0.2, t0: 0.19, t1: 0.55, w: 0.8, h: 0.5, box: true },
      ],
      canopy: { z0: -6.35, z1: -3.45, yb: 0.58, w: 0.74, h: 0.36, style: 'bubble' },
      probe: 1.0,
    },

    /* ------------------------------------------------------------ Sweden */
    gripen_e: {
      L: 15.2, nation: 'se', top: 0x6d777f, under: 0x7d8992, accent: 0x39434a, radome: 0x343c42,
      hb: 0.85, pow: 2.8,
      body: [
        [0.014, 0, 0.06, 0.035], [0.055, 0, 0.5, 0.23], [0.105, 0.01, 0.88, 0.36],
        [0.17, 0.03, 1.4, 0.5], [0.25, 0.06, 2.05, 0.66], [0.36, 0.08, 2.65, 0.78],
        [0.5, 0.08, 2.8, 0.8], [0.64, 0.06, 2.5, 0.74], [0.77, 0.04, 2.05, 0.62],
        [0.87, 0.02, 1.6, 0.5], [0.94, 0, 1.35, 0.4], [0.985, 0, 1.2, 0.32], [0.996, 0, 1.05, 0.25],
      ],
      wing: {
        stations: [[0.65, -0.8, 5.45, 0.04, 0.05], [2.8, 1.5, 2.95, 0.06, 0.045], [4.8, 3.85, 0.9, 0.08, 0.04]],
      },
      canards: { stations: [[0.36, -4.25, 1.45, 0.4, 0.04], [1.95, -3.02, 0.45, 0.44, 0.035]] },
      hstab: null,
      fin: {
        leZ: 3.8, yBase: 0.52,
        stations: [[0, 3.8, 2.45, 0, 0.05], [1.3, 4.95, 1.35, 0, 0.045], [2.65, 6.1, 0.68, 0, 0.04]],
      },
      nozzles: [{ x: 0, y: 0.03, r: 0.58 }],
      intakes: [
        { x: -0.84, y: -0.18, t0: 0.21, t1: 0.58, w: 0.66, h: 0.44, box: true },
        { x: 0.84, y: -0.18, t0: 0.21, t1: 0.58, w: 0.66, h: 0.44, box: true },
      ],
      canopy: { z0: -4.55, z1: -2.15, yb: 0.6, w: 0.68, h: 0.35, style: 'bubble' },
      probe: 0.8, tipRails: 2,
    },
  };

  function jetConfig(id) {
    const o = JETS[id];
    const L = o.L, half = L / 2;
    const zAt = (t) => -half + t * L;
    const body = o.body.map(([t, y, w, ht]) => [t, y, w, ht, ht * (o.hb ?? 0.82)]);
    const pods = (o.intakes || []).map((q) => {
      const z0 = zAt(q.t0), z1 = zAt(q.t1), zEnd = zAt(Math.min(0.975, q.t1 + 0.14));
      const hh = q.h;
      return {
        intake: [q.x, q.y, z0, q.w * 0.42, hh * 0.78, !!q.box],
        rings: [
          [z0, q.y, q.w * 0.9, hh * 0.86, hh * 0.78],
          [z0 + (z1 - z0) * 0.45, q.y, q.w, hh, hh * 0.88],
          [z1, q.y + 0.02, q.w * 0.94, hh * 0.9, hh * 0.8],
          [zEnd, q.y + 0.04, q.w * 0.62, hh * 0.6, hh * 0.5],
        ],
      };
    });
    // engine nacelles (Flanker family): smooth pods blending into the nozzles
    for (const q of o.nacelles || []) {
      const z0 = zAt(q.t0), z1 = zAt(q.t1), zEnd = zAt(Math.min(0.995, q.t1 + 0.03));
      pods.push({
        rings: [
          [z0, q.y, q.w * 0.8, q.h * 0.8, q.h * 0.65],
          [z0 + (z1 - z0) * 0.45, q.y - 0.01, q.w, q.h, q.h * 0.85],
          [z1, q.y, q.w * 0.97, q.h * 0.96, q.h * 0.82],
          [zEnd, q.y, q.w * 0.86, q.h * 0.8, q.h * 0.68],
        ],
      });
    }
    const tip = o.wing.stations[o.wing.stations.length - 1];
    const tipX = tip[0], tipY = tip[3], tipZ = tip[1] + tip[2] * 0.55;
    const extras = [...(o.extras || [])];
    if (o.tipPods) {
      const [pr, pl, pc] = o.tipPods;
      for (const s of [1, -1]) {
        extras.push({ geo: new THREE.CylinderGeometry(pr * 0.82, pr, pl, 10), color: pc, pos: [s * (tipX + pr * 0.55), tipY + 0.02, tipZ], rot: [Math.PI / 2, 0, 0] });
        extras.push({ geo: new THREE.ConeGeometry(pr, pl * 0.32, 10), color: pc, pos: [s * (tipX + pr * 0.55), tipY + 0.02, tipZ - pl * 0.66], rot: [-Math.PI / 2, 0, 0] });
      }
    } else if (o.tipRails) {
      for (const s of [1, -1]) {
        extras.push({ geo: new THREE.BoxGeometry(0.1, 0.14, 1.6), color: o.accent, pos: [s * (tipX + 0.09), tipY + 0.03, tipZ] });
        if (o.tipRails >= 2) {
          const mx = s * (tipX + 0.22), my = tipY + 0.03;
          extras.push({ geo: new THREE.CylinderGeometry(0.075, 0.075, 2.2, 8), color: 0xd9dde0, pos: [mx, my, tipZ - 0.1], rot: [Math.PI / 2, 0, 0] });
          extras.push({ geo: new THREE.ConeGeometry(0.075, 0.34, 8), color: 0xd9dde0, pos: [mx, my, tipZ - 1.37], rot: [-Math.PI / 2, 0, 0] });
          extras.push({ geo: new THREE.BoxGeometry(0.3, 0.022, 0.24), color: 0x4a5258, pos: [mx, my, tipZ + 0.85] });
          extras.push({ geo: new THREE.BoxGeometry(0.022, 0.3, 0.24), color: 0x4a5258, pos: [mx, my, tipZ + 0.85] });
        }
      }
    }
    const wingOut = { stations: o.wing.stations, c: o.top, u: o.under };
    const surf = (s) => (s ? { ...s, c: o.top, u: o.under } : null);
    const cfg = {
      jet: true, L, top: o.top, under: o.under, sides: 18, pow: o.pow || 2.9,
      body, bands: o.radome ? [[0.016, 0.062, o.radome, o.radome, 0.014]] : [],
      pods,
      wing: wingOut,
      lerx: surf(o.lerx),
      hstab: surf(o.hstab),
      fin: surf(o.fin),
      twinTail: o.twinTail || null,
      canards: surf(o.canards),
      ventral: surf(o.ventral),
      nozzles: (o.nozzles || []).map((n) => ({ ...n, z: half - 0.72 })),
      canopy: o.canopy,
      frameColor: 0x1e2427,
      jetModel: { pitot: o.probe || 0, irst: o.irst || 0, probe: 0 },
      extras,
    };
    const rnd = o.nation === 'fr' ? DECAL.fr() : o.nation === 'cn' ? DECAL.cn() : o.nation === 'se' ? DECAL.se()
      : o.nation === 'de' ? DECAL.balken() : o.nation === 'uk' ? DECAL.raf(true) : o.nation === 'su' ? DECAL.redStar()
      : o.nation === 'jp' ? DECAL.hinomaru(true) : DECAL.us();
    const span = o.wing.stations[o.wing.stations.length - 1][0];
    const wx = Math.max(1.1, span * 0.6);
    const ww = Math.min(1.45, span * 0.24);
    cfg.decals = {
      wing: [
        { tex: rnd, x: -wx, w: ww, h: ww, top: true, dz: 0.42 },
        { tex: rnd, x: wx, w: ww, h: ww, top: true, dz: 0.42 },
        { tex: rnd, x: wx, w: ww, h: ww, top: false, dz: 0.42 },
        { tex: rnd, x: -wx, w: ww, h: ww, top: false, dz: 0.42 },
      ],
      side: [{ tex: rnd, t: 0.68, y: 0.12, w: 0.68, h: 0.68, off: 0.03 }],
    };
    return cfg;
  }
  function jetBuild(id) { return build(jetConfig(id)); }


  const builders = {
    p51d: p51, p47d: p47, bf109g6: () => bf109('g6'), bf109u4: () => bf109('u4'),
    fw190a8: fw190, spitfire, tempest, yak3, yak9t, a6m5, ki84,
    f22a: () => jetBuild('f22a'), f35a: () => jetBuild('f35a'), fa18e: () => jetBuild('fa18e'),
    eft_de: () => jetBuild('eft_de'), tornado_ecr: () => jetBuild('tornado_ecr'), eft_uk: () => jetBuild('eft_uk'),
    f35b: () => jetBuild('f35b'), su57: () => jetBuild('su57'), su35s: () => jetBuild('su35s'),
    f15j: () => jetBuild('f15j'), f2a: () => jetBuild('f2a'), f35a_jp: () => jetBuild('f35a_jp'),
    rafale_c: () => jetBuild('rafale_c'), j20: () => jetBuild('j20'), gripen_e: () => jetBuild('gripen_e'),
  };

  let rawBuild = false;
  const bakedIds = jetModels ? new Set(jetModels.IDS) : new Set();
  return {
    build(id, opts) {
      rawBuild = !!(opts && opts.raw);
      try {
        // real-aircraft baked models take priority; the procedural loft is the
        // instant fallback until (or if) the async bake has not arrived
        if (!rawBuild && jetModels && bakedIds.has(id)) {
          const baked = jetModels.build(id);
          if (baked) return baked;
        }
        const fn = builders[id] || p51;
        return fn();
      } finally { rawBuild = false; }
    },
    paint, glass, darkMat, flatMat,
  };
}
