// Structural connectivity: which chunks are still anchored to the ground?
// Pure functions over a chunk list so it's unit-testable without three.js.
//
// A chunk is "anchored" if it is connected (face-adjacency chain) to any
// chunk flagged isFoundation (touches ground / attached to static world).
// Anything not anchored collapses.

// Find connected components among alive chunks via spatial hash adjacency.
// chunks: [{ id, alive, isFoundation, min:[x,y,z], max:[x,y,z] }]
// Returns array of arrays of chunk indices that are detached (should collapse).
export function findDetached(chunks, eps = 0.12) {
  const n = chunks.length;
  // Union-Find
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

  // Spatial hash on chunk centers (numeric keys — string keys here cause GC churn)
  const cell = 2.6;
  const hash = new Map();
  const keyOf = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
  const aliveIdx = [];
  for (let i = 0; i < n; i++) {
    if (!chunks[i].alive) continue;
    aliveIdx.push(i);
    const c = chunks[i];
    const cx = Math.floor((c.min[0] + c.max[0]) * 0.5 / cell);
    const cy = Math.floor((c.min[1] + c.max[1]) * 0.5 / cell);
    const cz = Math.floor((c.min[2] + c.max[2]) * 0.5 / cell);
    const k = keyOf(cx, cy, cz);
    if (!hash.has(k)) hash.set(k, []);
    hash.get(k).push(i);
  }

  const touches = (a, b) => {
    // AABB face adjacency: overlap on two axes and touching (within eps) on the third
    const ovX = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]);
    const ovY = Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]);
    const ovZ = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
    if (ovX < -eps || ovY < -eps || ovZ < -eps) return false;
    // touching or overlapping on all axes, with at least one axis "face" contact
    const contactX = ovX <= eps && ovX >= -eps;
    const contactY = ovY <= eps && ovY >= -eps;
    const contactZ = ovZ <= eps && ovZ >= -eps;
    if (contactY && ovX > eps * 2 && ovZ > eps * 2) return true; // stacked vertically
    if (contactX && ovY > eps * 2 && ovZ > eps * 2) return true;
    if (contactZ && ovX > eps * 2 && ovY > eps * 2) return true;
    // overlapping on all three (embedded) also counts
    if (ovX > eps && ovY > eps && ovZ > eps) return true;
    return false;
  };

  for (const i of aliveIdx) {
    const c = chunks[i];
    const cx = Math.floor((c.min[0] + c.max[0]) * 0.5 / cell);
    const cy = Math.floor((c.min[1] + c.max[1]) * 0.5 / cell);
    const cz = Math.floor((c.min[2] + c.max[2]) * 0.5 / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const bucket = hash.get(keyOf(cx + dx, cy + dy, cz + dz));
      if (!bucket) continue;
      for (const j of bucket) {
        if (j <= i) continue;
        if (touches(c, chunks[j])) union(i, j);
      }
    }
  }

  // Any component without a foundation member is detached
  const compHasFoundation = new Map();
  for (const i of aliveIdx) {
    const r = find(i);
    if (chunks[i].isFoundation) compHasFoundation.set(r, true);
  }
  const detached = new Map();
  for (const i of aliveIdx) {
    const r = find(i);
    if (!compHasFoundation.get(r)) {
      if (!detached.has(r)) detached.set(r, []);
      detached.get(r).push(i);
    }
  }
  return [...detached.values()];
}
