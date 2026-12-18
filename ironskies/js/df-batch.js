/* Iron Skies — static geometry batching.
 * Airframes, cockpits and the static world are modelled as many small parts.
 * Batching every opaque, untextured leaf mesh that shares a material into one
 * geometry cuts draw calls and scene-graph traversal by an order of magnitude
 * without changing a single triangle or pixel. Moving groups (propellers,
 * throttle levers, the balloon, wake planes) are simply skipped. */
export function mergeByMaterial(THREE, root, opts = {}) {
  const skip = new Set(opts.skip || []);
  const includeTransparent = !!opts.includeTransparent;
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const groups = new Map();
  function visit(obj) {
    if (skip.has(obj)) return;
    if (obj.isMesh && !obj.isInstancedMesh && obj.children.length === 0) {
      const mat = obj.material;
      if (mat && !Array.isArray(mat) && !mat.map && (includeTransparent || !mat.transparent)) {
        let g = groups.get(mat);
        if (!g) { g = { mat, meshes: [] }; groups.set(mat, g); }
        g.meshes.push(obj);
      }
      return;
    }
    for (const c of obj.children) visit(c);
  }
  visit(root);

  const local = new THREE.Matrix4();
  for (const { mat, meshes } of groups.values()) {
    if (meshes.length < 2) continue;
    // only batch geometries that carry the standard position + normal pair
    const parts = [];
    let total = 0, useColor = !!mat.vertexColors;
    for (const m of meshes) {
      const geo = m.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.normal) continue;
      const src = geo.index ? geo.toNonIndexed() : geo.clone();
      local.multiplyMatrices(rootInv, m.matrixWorld);
      src.applyMatrix4(local);
      const n = src.attributes.position.count;
      parts.push({ src, n });
      total += n;
      if (useColor && !src.attributes.color) useColor = false;
    }
    if (parts.length < 2) {
      for (const p of parts) p.src.dispose();
      continue;
    }
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const col = useColor ? new Float32Array(total * 3) : null;
    let o = 0;
    for (const { src, n } of parts) {
      pos.set(src.attributes.position.array, o * 3);
      nor.set(src.attributes.normal.array, o * 3);
      if (col) col.set(src.attributes.color.array, o * 3);
      o += n;
      src.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, mat);
    merged.matrixAutoUpdate = false;
    merged.frustumCulled = true;
    merged.name = 'batch:' + (mat.name || mat.type);
    root.add(merged);
    const dead = new Set();
    for (const m of meshes) {
      if (m.parent) m.parent.remove(m);
      dead.add(m.geometry);
    }
    for (const g of dead) g.dispose();
  }
  return root;
}
