import { G } from './state.js';
import { ARENA } from './config.js';
import { astar, smoothPath } from './core/astar.js';

// Ground-level navigation grid. Cells are blocked by alive chunks that
// intersect the walk band (0.3m .. 2.2m high). Updates incrementally
// when chunks are destroyed or collapse.
export class NavGrid {
  constructor() {
    const cell = ARENA.cell;
    this.cell = cell;
    this.half = ARENA.size / 2;
    this.w = Math.floor(ARENA.size / cell);
    this.h = this.w;
    this.blocked = new Uint8Array(this.w * this.h);
    this.counts = new Uint16Array(this.w * this.h); // # blocking chunks per cell
    this.rebuild();
  }

  toCell(x, z) {
    const cx = Math.floor((x + this.half) / this.cell);
    const cz = Math.floor((z + this.half) / this.cell);
    return [Math.max(0, Math.min(this.w - 1, cx)), Math.max(0, Math.min(this.h - 1, cz))];
  }
  toWorld(cx, cz) {
    return [cx * this.cell - this.half + this.cell / 2, cz * this.cell - this.half + this.cell / 2];
  }

  cellsForChunk(c) {
    // which cells does this chunk overlap (at ground band)?
    if (c.min[1] > 2.2 || c.max[1] < 0.3) return null;
    const [x0, z0] = this.toCell(c.min[0] + 0.01, c.min[2] + 0.01);
    const [x1, z1] = this.toCell(c.max[0] - 0.01, c.max[2] - 0.01);
    const out = [];
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) out.push(cz * this.w + cx);
    return out;
  }

  rebuild() {
    this.blocked.fill(0);
    this.counts.fill(0);
    for (const c of G.chunks.chunks) {
      if (!c.alive) continue;
      const cells = this.cellsForChunk(c);
      if (!cells) continue;
      c._navCells = cells;
      for (const i of cells) this.counts[i]++;
    }
    for (let i = 0; i < this.counts.length; i++) this.blocked[i] = this.counts[i] > 0 ? 1 : 0;
    // static props (barriers, station consoles) — sample physics-free list set by game
    if (this.extraBlockers) {
      for (const b of this.extraBlockers) {
        const cells = this.cellsForChunk(b);
        if (!cells) continue;
        for (const i of cells) this.blocked[i] = 1;
      }
    }
  }

  onChunkRemoved(c) {
    if (!c._navCells) return;
    for (const i of c._navCells) {
      this.counts[i] = Math.max(0, this.counts[i] - 1);
      if (this.counts[i] === 0 && !this._extraBlocked(i)) this.blocked[i] = 0;
    }
    c._navCells = null;
  }

  _extraBlocked(i) {
    if (!this.extraBlockers) return false;
    const cx = i % this.w, cz = (i / this.w) | 0;
    const [wx, wz] = this.toWorld(cx, cz);
    for (const b of this.extraBlockers) {
      if (wx >= b.min[0] - 0.01 && wx <= b.max[0] + 0.01 && wz >= b.min[2] - 0.01 && wz <= b.max[2] + 0.01) return true;
    }
    return false;
  }

  isBlockedWorld(x, z) {
    const [cx, cz] = this.toCell(x, z);
    return !!this.blocked[cz * this.w + cx];
  }

  // A* in world space. Returns array of [x, z] or null.
  findPath(fromX, fromZ, toX, toZ) {
    let [sx, sz] = this.toCell(fromX, fromZ);
    let [tx, tz] = this.toCell(toX, toZ);
    // nudge out of blocked cells
    if (this.blocked[sz * this.w + sx]) {
      const alt = this.nearestOpen(sx, sz);
      if (!alt) return null;
      [sx, sz] = alt;
    }
    if (this.blocked[tz * this.w + tx]) {
      const alt = this.nearestOpen(tx, tz);
      if (!alt) return null;
      [tx, tz] = alt;
    }
    const raw = astar(this, sx, sz, tx, tz);
    if (!raw) return null;
    const sm = smoothPath(this, raw);
    return sm.map(([cx, cz]) => this.toWorld(cx, cz));
  }

  nearestOpen(cx, cz, maxR = 6) {
    for (let r = 1; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.h) continue;
        if (!this.blocked[nz * this.w + nx]) return [nx, nz];
      }
    }
    return null;
  }
}
