import { test } from 'node:test';
import assert from 'node:assert/strict';
import { astar, smoothPath } from '../src/core/astar.js';
import { findDetached } from '../src/core/connectivity.js';
import { createMatchState, addCash, addKill, standings, finishMatch } from '../src/core/scoring.js';

// ---------- A* ----------
function gridFrom(rows) {
  const h = rows.length, w = rows[0].length;
  const blocked = new Uint8Array(w * h);
  rows.forEach((r, z) => [...r].forEach((ch, x) => { if (ch === '#') blocked[z * w + x] = 1; }));
  return { w, h, blocked };
}

test('astar finds straight path on open grid', () => {
  const g = gridFrom(['.....', '.....', '.....']);
  const path = astar(g, 0, 0, 4, 2);
  assert.ok(path);
  assert.deepEqual(path[0], [0, 0]);
  assert.deepEqual(path[path.length - 1], [4, 2]);
});

test('astar routes around walls', () => {
  // vertical wall at x=2 for rows 0..1, gap at row 2
  const g = gridFrom(['..#..', '..#..', '.....']);
  const path = astar(g, 0, 1, 4, 1);
  assert.ok(path);
  // must not cross blocked cells
  for (const [x, z] of path) assert.equal(g.blocked[z * g.w + x], 0);
  // must dip below the wall
  assert.ok(path.some(([, z]) => z === 2));
});

test('astar returns null when target unreachable', () => {
  const g = gridFrom(['..#..', '..#..', '..#..']);
  assert.equal(astar(g, 0, 0, 4, 0), null);
});

test('astar returns null when target is blocked', () => {
  const g = gridFrom(['...#']);
  assert.equal(astar(g, 0, 0, 3, 0), null);
});

test('smoothPath shortcuts open straight lines', () => {
  const g = gridFrom(['.......', '.......']);
  const path = astar(g, 0, 0, 6, 1);
  const sm = smoothPath(g, path);
  assert.ok(sm.length <= path.length);
  assert.deepEqual(sm[0], [0, 0]);
  assert.deepEqual(sm[sm.length - 1], [6, 1]);
});

// ---------- connectivity ----------
function chunk(id, min, max, isFoundation = false) {
  return { id, alive: true, isFoundation, min, max };
}

test('findDetached: floating chunk is detached', () => {
  const chunks = [
    chunk(0, [0, 0, 0], [2, 3, 0.3], true),       // ground wall
    chunk(1, [0, 10, 0], [2, 13, 0.3], false),    // floating far above
  ];
  const detached = findDetached(chunks);
  assert.equal(detached.length, 1);
  assert.deepEqual(detached[0], [1]);
});

test('findDetached: stacked wall stays anchored', () => {
  const chunks = [
    chunk(0, [0, 0, 0], [2, 3, 0.3], true),
    chunk(1, [0, 3, 0], [2, 6, 0.3], false),  // stacked on top
    chunk(2, [0, 6, 0], [2, 9, 0.3], false),  // and again
  ];
  assert.equal(findDetached(chunks).length, 0);
});

test('findDetached: removing middle support drops everything above', () => {
  // bottom + top remain after middle destroyed
  const chunks = [
    chunk(0, [0, 0, 0], [2, 3, 0.3], true),
    { id: 1, alive: false, isFoundation: false, min: [0, 3, 0], max: [2, 6, 0.3] },
    chunk(2, [0, 6, 0], [2, 9, 0.3], false),
    chunk(3, [0, 9, 0], [2, 9.3, 2], false), // floor slab resting on top wall
  ];
  const detached = findDetached(chunks);
  const ids = detached.flat().sort();
  assert.deepEqual(ids, [2, 3]);
});

test('findDetached: adjacent columns keep each other up', () => {
  const chunks = [
    chunk(0, [0, 0, 0], [2, 3, 0.3], true),
    chunk(1, [2, 0, 0], [4, 3, 0.3], true),
    // slab spanning both at height 3
    chunk(2, [0, 3, 0], [4, 3.3, 2], false),
    // wall above only column A (held via slab)
    chunk(3, [0, 3.3, 0], [2, 6, 0.3], false),
  ];
  assert.equal(findDetached(chunks).length, 0);
});

test('findDetached: dead chunks are ignored', () => {
  const chunks = [
    chunk(0, [0, 0, 0], [2, 3, 0.3], true),
    { id: 1, alive: false, isFoundation: false, min: [0, 10, 0], max: [2, 13, 0.3] },
  ];
  assert.equal(findDetached(chunks).length, 0);
});

// ---------- scoring ----------
test('scoring: standings rank by cash then kills', () => {
  const st = createMatchState([0, 1, 2]);
  addCash(st, 1, 10000);
  addKill(st, 0, 200);
  addKill(st, 2, 200);
  addKill(st, 2, 200);
  const s = standings(st);
  assert.equal(s[0].id, 1);
  assert.equal(s[1].id, 2); // more kills than team 0
  assert.equal(s[2].id, 0);
});

test('scoring: finishMatch picks the winner', () => {
  const st = createMatchState([0, 1]);
  addCash(st, 0, 5000);
  assert.equal(finishMatch(st), 0);
  assert.equal(st.over, true);
});
