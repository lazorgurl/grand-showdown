// Pure A* over a grid with 8-connectivity and corner-cut prevention.
// grid: { w, h, blocked: Uint8Array } — index = z * w + x

export function astar(grid, sx, sz, tx, tz, maxIter = 20000) {
  const { w, h, blocked } = grid;
  if (sx === tx && sz === tz) return [[sx, sz]];
  const inb = (x, z) => x >= 0 && z >= 0 && x < w && z < h;
  if (!inb(sx, sz) || !inb(tx, tz)) return null;
  if (blocked[tz * w + tx]) return null;

  const open = new MinHeap();
  const gScore = new Map();
  const came = new Map();
  const key = (x, z) => z * w + x;
  const hFn = (x, z) => {
    const dx = Math.abs(x - tx), dz = Math.abs(z - tz);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  };
  const startK = key(sx, sz);
  gScore.set(startK, 0);
  open.push(hFn(sx, sz), startK);

  const DIRS = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
  ];
  let iter = 0;
  while (open.size > 0 && iter++ < maxIter) {
    const curK = open.pop();
    const cx = curK % w, cz = (curK / w) | 0;
    if (cx === tx && cz === tz) {
      // reconstruct
      const path = [];
      let k = curK;
      while (k !== undefined) {
        path.push([k % w, (k / w) | 0]);
        k = came.get(k);
      }
      path.reverse();
      return path;
    }
    const cg = gScore.get(curK);
    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (!inb(nx, nz)) continue;
      if (blocked[nz * w + nx]) continue;
      // prevent cutting corners diagonally past blocked orthogonals
      if (dx !== 0 && dz !== 0) {
        if (blocked[cz * w + nx] || blocked[nz * w + cx]) continue;
      }
      const nk = key(nx, nz);
      const ng = cg + cost;
      if (ng < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, ng);
        came.set(nk, curK);
        open.push(ng + hFn(nx, nz), nk);
      }
    }
  }
  return null;
}

// Binary min-heap keyed by priority. Stores [priority, value] pairs flattened.
class MinHeap {
  constructor() { this.p = []; this.v = []; }
  get size() { return this.p.length; }
  push(pri, val) {
    const { p, v } = this;
    p.push(pri); v.push(val);
    let i = p.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (p[par] <= p[i]) break;
      [p[par], p[i]] = [p[i], p[par]];
      [v[par], v[i]] = [v[i], v[par]];
      i = par;
    }
  }
  pop() {
    const { p, v } = this;
    const top = v[0];
    const lp = p.pop(), lv = v.pop();
    if (p.length > 0) {
      p[0] = lp; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < p.length && p[l] < p[s]) s = l;
        if (r < p.length && p[r] < p[s]) s = r;
        if (s === i) break;
        [p[s], p[i]] = [p[i], p[s]];
        [v[s], v[i]] = [v[i], v[s]];
        i = s;
      }
    }
    return top;
  }
}

// Smooth a path by skipping waypoints with clear line of sight (grid Bresenham).
export function smoothPath(grid, path) {
  if (!path || path.length <= 2) return path;
  const { w, blocked } = grid;
  const clear = (x0, z0, x1, z1) => {
    let dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0);
    let sx = x0 < x1 ? 1 : -1, sz = z0 < z1 ? 1 : -1;
    let err = dx - dz, x = x0, z = z0;
    for (;;) {
      if (blocked[z * w + x]) return false;
      if (x === x1 && z === z1) return true;
      const e2 = 2 * err;
      if (e2 > -dz) { err -= dz; x += sx; }
      if (e2 < dx) { err += dx; z += sz; }
      // guard against diagonal corner squeeze
      if (x !== x0 && z !== z0 && (blocked[z0 * w + x] || blocked[z * w + x0])) {
        if (Math.abs(x - x0) === Math.abs(z - z0)) return false;
      }
    }
  };
  const out = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !clear(path[i][0], path[i][1], path[j][0], path[j][1])) j--;
    out.push(path[j]);
    i = j;
  }
  return out;
}
