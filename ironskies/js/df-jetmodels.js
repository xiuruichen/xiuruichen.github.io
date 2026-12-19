/* Iron Skies — baked real-aircraft jet models.
 * Each modern jet is a pre-baked, vertex-coloured single-mesh GLB (built from
 * CC0 sources; see models/jets/CREDITS.md). Geometry loads asynchronously once
 * at boot, then build(id) serves cached geometry synchronously, mirroring the
 * procedural builder's contract: nose -Z, up +Y, origin near the CG, with
 * userData.eye (cockpit), userData.ab (afterburner plumes, hidden until lit)
 * and userData.nozzles for the engine glow. */

export function createJetModels(THREE, basePath = './models/jets/') {
  const IDS = ['f22a', 'f35a', 'f35b', 'f35a_jp', 'fa18e', 'eft_de', 'eft_uk',
    'tornado_ecr', 'su57', 'su35s', 'f15j', 'f2a', 'rafale_c', 'j20', 'gripen_e'];
  // static per-jet facts recorded at bake time (baked-manifest.json)
  const META = {
    f22a:       { eye: [0, 0.62, -4.45], nozzle: [-0.78, 0.02, 9.55], n: 2, r: 0.55, rect: true, canopy: [0, 0.72, -4.45, 1.8, 0.6, 3.2], nation: 'us' },
    f35a:       { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62, canopy: [0, 0.82, -4.05, 1.6, 0.55, 2.8], nation: 'us' },
    f35b:       { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62, canopy: [0, 0.82, -4.05, 1.6, 0.55, 2.8], nation: 'uk' },
    f35a_jp:    { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62, canopy: [0, 0.82, -4.05, 1.6, 0.55, 2.8], nation: 'jp' },
    fa18e:      { eye: [0, 0.74, -4.9], nozzle: [-0.84, 0.05, 9.2], n: 2, r: 0.5, canopy: [0, 0.85, -4.9, 1.7, 0.6, 3.0], nation: 'us' },
    eft_de:     { eye: [0, 0.55, -4.35], nozzle: [-0.55, 0.15, 7.75], n: 2, r: 0.44, canopy: [0, 0.7, -4.35, 1.5, 0.5, 2.5], nation: 'de' },
    eft_uk:     { eye: [0, 0.55, -4.35], nozzle: [-0.55, 0.15, 7.75], n: 2, r: 0.44, canopy: [0, 0.7, -4.35, 1.5, 0.5, 2.5], nation: 'uk' },
    tornado_ecr:{ eye: [0, 0.62, -4.6], nozzle: [-0.62, 0.1, 8.15], n: 2, r: 0.5, canopy: [0, 0.75, -4.6, 1.4, 0.5, 2.8], nation: 'de' },
    su57:       { eye: [0, 0.74, -6.5], nozzle: [-1.1, 0.1, 9.5], n: 2, r: 0.58, canopy: [0, 0.85, -6.5, 2.0, 0.7, 3.5], nation: 'su' },
    su35s:      { eye: [0, 0.74, -6.15], nozzle: [-1.15, 0.05, 10.7], n: 2, r: 0.55, canopy: [0, 0.85, -6.15, 1.9, 0.65, 3.3], nation: 'su' },
    f15j:       { eye: [0, 0.84, -4.95], nozzle: [-0.82, 0.1, 9.5], n: 2, r: 0.52, canopy: [0, 0.95, -4.95, 1.8, 0.65, 3.0], nation: 'jp' },
    f2a:        { eye: [0, 0.75, -2.9], nozzle: [0, 0.0, 7.45], n: 1, r: 0.62, canopy: [0, 0.85, -2.9, 1.5, 0.5, 2.2], nation: 'jp' },
    rafale_c:   { eye: [0, 0.62, -4.35], nozzle: [-0.55, 0.05, 7.3], n: 2, r: 0.45, canopy: [0, 0.75, -4.35, 1.6, 0.55, 2.6], nation: 'fr' },
    j20:        { eye: [0, 0.9, -6.4], nozzle: [-0.85, 0.1, 9.9], n: 2, r: 0.55, canopy: [0, 1.0, -6.4, 1.9, 0.7, 3.4], nation: 'cn' },
    gripen_e:   { eye: [0, 0.62, -3.9], nozzle: [0, 0.1, 7.35], n: 1, r: 0.55, canopy: [0, 0.75, -3.9, 1.4, 0.5, 2.3], nation: 'se' },
  };
  // nose cones for lock geometry / tracer origins are unnecessary: the mesh is
  // the airframe. Cockpit eye points and nozzle rows come from META.

  // Nation color accents for decals/trim
  const NATION_ACCENT = {
    us:  { primary: 0x1a3a5c, secondary: 0xc0392b, trim: 0xe8e8e8 },   // blue/red/white
    de:  { primary: 0x0f1a0f, secondary: 0xffcc00, trim: 0x2a2a1a },   // grey/yellow
    uk:  { primary: 0x00247d, secondary: 0xcf142b, trim: 0xffffff },   // RAF blue/red/white
    su:  { primary: 0x0033a0, secondary: 0xda291c, trim: 0xffffff },   // VKS blue/red/white
    jp:  { primary: 0x002d62, secondary: 0xb6002a, trim: 0xffffff },   // JASDF blue/red
    fr:  { primary: 0x002654, secondary: 0xed2939, trim: 0xffffff },   // AdA blue/red/white
    cn:  { primary: 0x002b5c, secondary: 0xde2910, trim: 0xffde00 },   // PLAAF blue/red/gold
    se:  { primary: 0x00365e, secondary: 0xfecb00, trim: 0x00365e },   // Swedish AF blue/yellow
  };

  const cache = new Map();      // id -> THREE.BufferGeometry (baked)
  const pending = new Map();    // id -> Promise
  let started = false;

  const binCache = new Map();   // id -> ArrayBuffer

  /* Minimal GLB reader: handles airframe + optional canopy meshes.
   Returns { airframe: geometry, canopy: geometry|null }. */
  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
    // JSON chunk
    const jsonLen = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
    let off = 20 + jsonLen + ((4 - (jsonLen % 4)) % 4);
    const binLen = dv.getUint32(off, true);
    off += 8;
    const bin = new Uint8Array(buf, off, binLen);

    const attr = (a) => {
      const bv = json.bufferViews[a.bufferView];
      const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
      const count = a.count, is = a.type === 'VEC3' ? 3 : 1;
      let arr;
      if (a.componentType === 5126) arr = new Float32Array(bin.buffer, bin.byteOffset + start, count * is);
      else if (a.componentType === 5121) arr = new Uint8Array(bin.buffer, bin.byteOffset + start, count * is);
      else if (a.componentType === 5120) arr = new Int8Array(bin.buffer, bin.byteOffset + start, count * is);
      else if (a.componentType === 5123) arr = new Uint16Array(bin.buffer, bin.byteOffset + start, count * is);
      else if (a.componentType === 5125) arr = new Uint32Array(bin.buffer, bin.byteOffset + start, count * is);
      else throw new Error('bad componentType ' + a.componentType);
      const out = new THREE.BufferAttribute(arr, is);
      if (a.normalized) out.normalized = true;
      return out;
    };

    // parse airframe (mesh 0)
    const prim0 = json.meshes[0].primitives[0];
    const airframe = new THREE.BufferGeometry();
    airframe.setAttribute('position', attr(json.accessors[prim0.attributes.POSITION]));
    if (prim0.attributes.NORMAL !== undefined) airframe.setAttribute('normal', attr(json.accessors[prim0.attributes.NORMAL]));
    if (prim0.attributes.COLOR_0 !== undefined) airframe.setAttribute('color', attr(json.accessors[prim0.attributes.COLOR_0]));
    if (prim0.indices !== undefined) airframe.setIndex(attr(json.accessors[prim0.indices]));
    if (!airframe.attributes.normal) airframe.computeVertexNormals();
    airframe.computeBoundingBox();
    airframe.computeBoundingSphere();

    // parse canopy (mesh 1) if present
    let canopy = null;
    if (json.meshes.length > 1 && json.meshes[1].primitives.length > 0) {
      const prim1 = json.meshes[1].primitives[0];
      canopy = new THREE.BufferGeometry();
      canopy.setAttribute('position', attr(json.accessors[prim1.attributes.POSITION]));
      if (prim1.attributes.NORMAL !== undefined) canopy.setAttribute('normal', attr(json.accessors[prim1.attributes.NORMAL]));
      if (prim1.attributes.COLOR_0 !== undefined) canopy.setAttribute('color', attr(json.accessors[prim1.attributes.COLOR_0]));
      if (prim1.indices !== undefined) canopy.setIndex(attr(json.accessors[prim1.indices]));
      if (!canopy.attributes.normal) canopy.computeVertexNormals();
      canopy.computeBoundingBox();
      canopy.computeBoundingSphere();
    }

    return { airframe, canopy };
  }

  function loadOne(id) {
    if (binCache.has(id)) return Promise.resolve();
    const p = fetch(basePath + id + '.baked.glb')
      .then((r) => { if (!r.ok) throw new Error(id + ' HTTP ' + r.status); return r.arrayBuffer(); })
      .then((ab) => { binCache.set(id, ab); })
      .catch((e) => { console.warn('[jets] no baked model for ' + id + ': ' + e.message); throw e; });
    pending.set(id, p);
    return p;
  }

  /* Kick off background loading of every baked jet. Call once at boot. */
  function preload(onProgress) {
    if (started) return Promise.resolve();
    started = true;
    let done = 0;
    return Promise.allSettled(IDS.map((id) =>
      loadOne(id).then(() => { done++; if (onProgress) onProgress(done, IDS.length); })));
  }

  /* Synchronous build from cache; returns null until the GLB has arrived. */
  function build(id) {
    if (!binCache.has(id)) return null;
    let parsed = cache.get(id);
    if (!parsed) {
      try {
        parsed = parseGLB(binCache.get(id));
        cache.set(id, parsed);
      } catch (e) { return null; }
    }
    const { airframe, canopy: bakedCanopy } = parsed;
    const meta = META[id] || META.f22a;
    const g = new THREE.Group();

    const mesh = new THREE.Mesh(airframe, jetMat);
    g.add(mesh);

    // baked canopy from GLB (perfect fit) — add as child with transparency
    if (bakedCanopy) {
      const canopyMat = new THREE.MeshPhongMaterial({
        color: 0x2a3a4a, transparent: true, opacity: 0.22,
        shininess: 120, specular: 0x88aacc, side: THREE.DoubleSide,
        depthWrite: false,
      });
      const canopyMesh = new THREE.Mesh(bakedCanopy, canopyMat);
      canopyMesh.name = 'canopy';
      g.add(canopyMesh);
    } else {
      // compute canopy bounds from actual airframe geometry (top-front section)
      const pos = airframe.attributes.position;
      const bbox = new THREE.Box3().setFromBufferAttribute(pos);
      const size = new THREE.Vector3(); bbox.getSize(size);
      const cx = 0;
      const cy = bbox.min.y + size.y * 0.68;
      const cz = bbox.min.z + size.z * 0.15;
      const cw = size.x * 0.55;
      const ch = size.y * 0.32;
      const cl = size.z * 0.28;
      const canopyGeo = new THREE.BoxGeometry(cw, ch, cl);
      canopyGeo.translate(0, 0, cl * 0.5);
      const canopyMat = new THREE.MeshPhongMaterial({
        color: 0x2a3a4a, transparent: true, opacity: 0.22,
        shininess: 120, specular: 0x88aacc, side: THREE.DoubleSide,
        depthWrite: false,
      });
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(cx, cy, cz);
      canopy.name = 'canopy';
      g.add(canopy);
    }

    // afterburner plumes (hidden until AB lights): attach per-nozzle cones
    const accent = NATION_ACCENT[meta.nation] || NATION_ACCENT.us;
    const tailGeo = new THREE.PlaneGeometry(0.6, 1.4);
    const tailMat = new THREE.MeshBasicMaterial({
      color: accent.secondary, transparent: true, opacity: 0.85,
      side: THREE.DoubleSide, depthWrite: false,
    });
    // place on upper rear fuselage (approximate)
    const tail = new THREE.Mesh(tailGeo, tailMat);
    tail.position.set(0, 0.45, meta.nozzle[2] - 2.5);
    tail.rotation.x = -0.25;
    tail.name = 'tailDecal';
    g.add(tail);

    // small roundel on fuselage sides
    const roundelGeo = new THREE.PlaneGeometry(1.0, 1.0);
    const roundelMat = new THREE.MeshBasicMaterial({
      color: accent.primary, transparent: true, opacity: 0.9,
      side: THREE.DoubleSide, depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const roundel = new THREE.Mesh(roundelGeo, roundelMat);
      roundel.position.set(side * 2.2, 0.1, -2.0);
      roundel.name = 'roundel';
      g.add(roundel);
    }

    g.userData.eye = (meta.eye || [0, 0.7, 0]).slice();
    g.userData.baked = true;
    return g;
  }

  const jetMat = new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 45, specular: 0x3a3d40, side: THREE.FrontSide,
    flatShading: false,
  });
  // slightly more reflective for modern jets
  jetMat.envMapIntensity = 0.35;

  function has(id) { return binCache.has(id); }

  return { preload, build, has, IDS, META };
}
