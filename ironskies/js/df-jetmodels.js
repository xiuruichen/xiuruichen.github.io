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
    f22a:       { eye: [0, 0.62, -4.45], nozzle: [-0.78, 0.02, 9.55], n: 2, r: 0.55, rect: true },
    f35a:       { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62 },
    f35b:       { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62 },
    f35a_jp:    { eye: [0, 0.72, -4.05], nozzle: [0, 0.1, 7.7], n: 1, r: 0.62 },
    fa18e:      { eye: [0, 0.74, -4.9], nozzle: [-0.84, 0.05, 9.2], n: 2, r: 0.5 },
    eft_de:     { eye: [0, 0.55, -4.35], nozzle: [-0.55, 0.15, 7.75], n: 2, r: 0.44 },
    eft_uk:     { eye: [0, 0.55, -4.35], nozzle: [-0.55, 0.15, 7.75], n: 2, r: 0.44 },
    tornado_ecr:{ eye: [0, 0.62, -4.6], nozzle: [-0.62, 0.1, 8.15], n: 2, r: 0.5 },
    su57:       { eye: [0, 0.74, -6.5], nozzle: [-1.1, 0.1, 9.5], n: 2, r: 0.58 },
    su35s:      { eye: [0, 0.74, -6.15], nozzle: [-1.15, 0.05, 10.7], n: 2, r: 0.55 },
    f15j:       { eye: [0, 0.84, -4.95], nozzle: [-0.82, 0.1, 9.5], n: 2, r: 0.52 },
    f2a:        { eye: [0, 0.75, -2.9], nozzle: [0, 0.0, 7.45], n: 1, r: 0.62 },
    rafale_c:   { eye: [0, 0.62, -4.35], nozzle: [-0.55, 0.05, 7.3], n: 2, r: 0.45 },
    j20:        { eye: [0, 0.9, -6.4], nozzle: [-0.85, 0.1, 9.9], n: 2, r: 0.55 },
    gripen_e:   { eye: [0, 0.62, -3.9], nozzle: [0, 0.1, 7.35], n: 1, r: 0.55 },
  };
  // nose cones for lock geometry / tracer origins are unnecessary: the mesh is
  // the airframe. Cockpit eye points and nozzle rows come from META.

  const cache = new Map();      // id -> THREE.BufferGeometry (baked)
  const pending = new Map();    // id -> Promise
  let started = false;

  const binCache = new Map();   // id -> ArrayBuffer

  /* Minimal GLB reader: one mesh, POSITION + NORMAL + COLOR_0 (+ indices). */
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

    const prim = json.meshes[0].primitives[0];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', attr(json.accessors[prim.attributes.POSITION]));
    if (prim.attributes.NORMAL !== undefined) geo.setAttribute('normal', attr(json.accessors[prim.attributes.NORMAL]));
    if (prim.attributes.COLOR_0 !== undefined) geo.setAttribute('color', attr(json.accessors[prim.attributes.COLOR_0]));
    if (prim.indices !== undefined) geo.setIndex(attr(json.accessors[prim.indices]));
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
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
    let geo = cache.get(id);
    if (!geo) {
      try {
        geo = parseGLB(binCache.get(id));
        cache.set(id, geo);
      } catch (e) { return null; }
    }
    const meta = META[id] || META.f22a;
    const g = new THREE.Group();

    const mesh = new THREE.Mesh(geo, jetMat);
    g.add(mesh);

    // afterburner plumes (hidden until AB lights): attach per-nozzle cones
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
    for (let i = 0; i < (meta.n || 1); i++) {
      const sx = meta.n > 1 ? (i === 0 ? -1 : 1) * meta.nozzle[0] : 0;
      const x = meta.n > 1 ? sx : meta.nozzle[0];
      const r = meta.r || 0.55;
      if (meta.rect) {
        const fl = new THREE.Mesh(new THREE.ConeGeometry(r * 1.02, 3.0, 10, 1, true), flameMat);
        fl.rotation.x = Math.PI / 2;
        fl.scale.set(2.1, 1, 0.46);
        fl.position.set(x, meta.nozzle[1], meta.nozzle[2] + 1.45);
        abGroup.add(fl);
        const co = new THREE.Mesh(new THREE.ConeGeometry(r * 0.55, 1.7, 8, 1, true), coreMat);
        co.rotation.x = Math.PI / 2;
        co.scale.set(2.0, 1, 0.4);
        co.position.set(x, meta.nozzle[1], meta.nozzle[2] + 0.82);
        abGroup.add(co);
      } else {
        const fl = new THREE.Mesh(new THREE.ConeGeometry(r * 0.76, 2.8, 12, 1, true), flameMat);
        fl.rotation.x = Math.PI / 2;
        fl.position.set(x, meta.nozzle[1], meta.nozzle[2] + 1.4);
        abGroup.add(fl);
        const co = new THREE.Mesh(new THREE.ConeGeometry(r * 0.4, 1.6, 10, 1, true), coreMat);
        co.rotation.x = Math.PI / 2;
        co.position.set(x, meta.nozzle[1], meta.nozzle[2] + 0.8);
        abGroup.add(co);
      }
    }
    abGroup.visible = false;
    g.add(abGroup);
    g.userData.ab = abGroup;

    g.userData.eye = (meta.eye || [0, 0.7, 0]).slice();
    g.userData.baked = true;
    return g;
  }

  const jetMat = new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 30, specular: 0x2b2d2e, side: THREE.FrontSide,
  });

  function has(id) { return binCache.has(id); }

  return { preload, build, has, IDS, META };
}
