// Ways for lines: only level and upright, round the boxes, and beside lines that are there and not on them.
// boxes [{x, y, w, h}], ends: the places a line may start and end [{x, y, side: "l" | "r" | "t" | "b"}], used: lines so far
// [[[x, y], …]]. Returns {from, to, points}, the points being the corners between both ends; null when there is no way.
const OUT = 30, NEAR = 9, STEP = 12, TURN = 45;
const DIR = { r: [1, 0], l: [-1, 0], b: [0, 1], t: [0, -1] };
const over = (a1, a2, b1, b2) => Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2));

export function route(boxes, starts, ends, used = []) {
  const out = (p) => [p.x + DIR[p.side][0] * OUT, p.y + DIR[p.side][1] * OUT], S = starts.map(out), G = ends.map(out);
  const all = [...S, ...G], lo = [0, 1].map((i) => Math.min(...all.map((p) => p[i])) - 400), hi = [0, 1].map((i) => Math.max(...all.map((p) => p[i])) + 400);
  const lines = [new Set(all.map((p) => p[0])), new Set(all.map((p) => p[1]))];
  for (const b of boxes) for (const [i, a, z] of [[0, b.x, b.x + b.w], [1, b.y, b.y + b.h]]) for (let k = 0; k < (i ? 2 : 4); k++) { lines[i].add(a - OUT - k * STEP); lines[i].add(z + OUT + k * STEP); if (i && !k) { lines[i].add(a - 18); lines[i].add(z + 18); } }
  const [X, Y] = lines.map((s, i) => [...s].filter((v) => v >= lo[i] && v <= hi[i]).sort((a, b) => a - b));
  if (X.length * Y.length > 60_000) return null;
  const thick = boxes.map((b) => [b.x - NEAR, b.y - NEAR, b.x + b.w + NEAR, b.y + b.h + NEAR]);
  const segs = used.flatMap((p) => p.slice(1).map((q, i) => [p[i][0], p[i][1], q[0], q[1]]));
  const free = (x1, y1, x2, y2) => !thick.some((b) => over(x1, x2, b[0], b[2]) >= 0 && over(y1, y2, b[1], b[3]) >= 0 && (x1 === x2 ? x1 > b[0] && x1 < b[2] && over(y1, y2, b[1], b[3]) > 0 : y1 > b[1] && y1 < b[3] && over(x1, x2, b[0], b[2]) > 0));
  // A place where a line starts or ends already: another side is better when it is near.
  const taken = (p) => (used.some((l) => [l[0], l.at(-1)].some((q) => q[0] === p.x && q[1] === p.y)) ? 150 : 0);
  const costs = new Map();
  /** What a step costs beside its length: on a line that is there dearly, across one a little. -1: a box is in the way. */
  const step = (x1, y1, x2, y2, key) => {
    let c = costs.get(key);
    if (c !== undefined) return c;
    c = free(x1, y1, x2, y2) ? 0 : -1;
    if (!c) for (const [a, b, d, e] of segs) {
      const up = a === d, mine = x1 === x2;
      if (up === mine) { if (Math.abs(up ? a - x1 : b - y1) < 6 && (up ? over(b, e, y1, y2) : over(a, d, x1, x2)) > 0) c += 260; }
      else if ((up ? over(a, a, x1, x2) : over(b, b, y1, y2)) >= 0 && (up ? over(y1, y1, b, e) : over(x1, x1, a, d)) >= 0) c += 12;
    }
    costs.set(key, c);
    return c;
  };
  const W = X.length, id = (i, j, d) => (j * W + i) * 4 + d, D = [DIR.r, DIR.b, DIR.l, DIR.t], names = "rblt";
  const best = new Map(), from = new Map(), heap = [];
  const push = (n) => { let i = heap.push(n) - 1; while (i && heap[(i - 1) >> 1][0] > n[0]) { heap[i] = heap[(i - 1) >> 1]; i = (i - 1) >> 1; } heap[i] = n; };
  const pop = () => { const top = heap[0], n = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= n[0]) break; heap[i] = heap[c]; i = c; } heap[i] = n; } return top; };
  starts.forEach((s, k) => { const i = X.indexOf(S[k][0]), j = Y.indexOf(S[k][1]), d = names.indexOf(s.side), key = id(i, j, d); const c = taken(s); if (!(best.get(key) <= c)) { best.set(key, c); from.set(key, { start: k }); push([c, i, j, d]); } });
  const goals = new Map(ends.map((e, k) => [`${G[k]}`, k]));
  while (heap.length) {
    const [cost, i, j, d] = pop(), key = id(i, j, d);
    if (d > 3) { // arrived
      const points = [], k = i; let at = j, start;
      for (let s = at; s !== undefined;) { const n = Math.floor(s / 4); points.unshift([X[n % W], Y[Math.floor(n / W)]]); const f = from.get(s); start = f.start; s = f.prev; }
      const a = starts[start], b = ends[k], path = [[a.x, a.y], ...points, [b.x, b.y]];
      return { from: a, to: b, points: path.filter((p, n) => n > 0 && n < path.length - 1 && !((path[n - 1][0] === p[0] && p[0] === path[n + 1][0]) || (path[n - 1][1] === p[1] && p[1] === path[n + 1][1]))) };
    }
    if (cost > best.get(key)) continue;
    const g = goals.get(`${[X[i], Y[j]]}`);
    if (g !== undefined) { const want = (names.indexOf(ends[g].side) + 2) % 4; if ((d + 2) % 4 !== want) push([cost + (d === want ? 0 : TURN) + taken(ends[g]), g, key, 4]); }
    for (let n = 0; n < 4; n++) {
      if ((n + 2) % 4 === d) continue;
      const a = i + D[n][0], b = j + D[n][1];
      if (a < 0 || b < 0 || a >= W || b >= Y.length) continue;
      const extra = step(X[i], Y[j], X[a], Y[b], n < 2 ? id(i, j, n) : id(a, b, n - 2));
      if (extra < 0) continue;
      const c = cost + Math.abs(X[a] - X[i]) + Math.abs(Y[b] - Y[j]) + extra + (n === d ? 0 : TURN), k = id(a, b, n);
      if (c < (best.get(k) ?? Infinity)) { best.set(k, c); from.set(k, { prev: key, start: from.get(key).start }); push([c, a, b, n]); }
    }
  }
  return null;
}
